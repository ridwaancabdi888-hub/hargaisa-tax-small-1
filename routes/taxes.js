// ============================================
// Tax Management Routes
// ============================================
const express = require('express');
const db = require('../config/database');
const demoStore = require('../data/demoStore');
const {
  isValidDateOnly,
  parseMoney,
  parsePositiveInteger,
  toCents
} = require('../lib/validation');

const router = express.Router();
const isDemo = () => process.env.VERCEL || process.env.DEMO_MODE === 'true';

class PaymentError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// A property has one tax amount and a Paid/Unpaid status, so a payment must
// settle the whole amount and can only be taken while the tax is unpaid.
// Otherwise a partial payment would mark the tax as paid, and paying twice
// would add a second payment row (shown twice in the tax list).
function checkPaymentAllowed(property, amount) {
  if (property.tax_status === 'Paid') {
    throw new PaymentError(409, `Tax for ${property.property_code} is already paid.`);
  }
  if (toCents(amount) < toCents(property.tax_amount)) {
    throw new PaymentError(
      400,
      `Payment amount must cover the full tax due ($${Number(property.tax_amount).toFixed(2)}).`
    );
  }
}

function latestDemoPayment(propertyId) {
  return demoStore.payments
    .filter((item) => item.property_id === propertyId)
    .reduce((latest, item) => {
      if (!latest) return item;
      if (item.payment_date !== latest.payment_date) {
        return item.payment_date > latest.payment_date ? item : latest;
      }
      return item.id > latest.id ? item : latest;
    }, null);
}

// GET /api/taxes
// One row per property with its most recent payment (if any).
router.get('/taxes', async (req, res) => {
  if (isDemo()) {
    const rows = demoStore.properties.map((property) => {
      const payment = latestDemoPayment(property.id);
      return {
        id: property.id,
        property_code: property.property_code,
        owner_name: property.owner_name,
        tax_amount: property.tax_amount,
        tax_status: property.tax_status,
        payment_amount: payment ? payment.amount : null,
        payment_date: payment ? payment.payment_date : null
      };
    });
    return res.json(rows);
  }

  try {
    const [rows] = await db.execute(`
      SELECT p.id, p.property_code, p.owner_name, p.tax_amount, p.tax_status,
             tp.amount AS payment_amount, tp.payment_date
      FROM properties p
      LEFT JOIN tax_payments tp ON tp.id = (
        SELECT latest.id FROM tax_payments latest
        WHERE latest.property_id = p.id
        ORDER BY latest.payment_date DESC, latest.id DESC
        LIMIT 1
      )
      ORDER BY p.created_at DESC
    `);
    return res.json(rows);
  } catch (error) {
    console.error('Get taxes error:', error);
    return res.status(500).json({ message: 'Unable to load tax records.' });
  }
});

// POST /api/taxes/pay
router.post('/taxes/pay', async (req, res) => {
  const { property_id, amount, payment_date } = req.body || {};

  if (property_id === undefined || amount === undefined || !payment_date) {
    return res.status(400).json({ message: 'Property ID, amount and date are required.' });
  }

  const propertyId = parsePositiveInteger(property_id);
  const paymentAmount = parseMoney(amount);
  if (propertyId === null) {
    return res.status(400).json({ message: 'Property ID must be a positive integer.' });
  }
  if (paymentAmount === null) {
    return res.status(400).json({ message: 'Payment amount must be a positive amount with at most two decimals.' });
  }
  if (!isValidDateOnly(payment_date)) {
    return res.status(400).json({ message: 'Payment date must be a valid YYYY-MM-DD date.' });
  }

  if (isDemo()) {
    const property = demoStore.properties.find((item) => item.id === propertyId);
    if (!property) return res.status(404).json({ message: 'Property not found.' });
    try {
      checkPaymentAllowed(property, paymentAmount);
    } catch (error) {
      return res.status(error.status).json({ message: error.message });
    }

    property.tax_status = 'Paid';
    demoStore.payments.push({
      id: demoStore.payments.reduce((max, item) => Math.max(max, item.id), 0) + 1,
      property_id: propertyId,
      amount: paymentAmount,
      payment_date,
      status: 'Paid'
    });

    return res.json({ success: true, message: 'Payment recorded successfully.' });
  }

  // Lock the property row so two submissions of the same payment cannot
  // both see it as unpaid; the payment and the status change are saved
  // together or not at all.
  let connection;
  try {
    connection = await db.getConnection();
    await connection.beginTransaction();

    const [propertyRows] = await connection.execute(
      'SELECT id, property_code, tax_amount, tax_status FROM properties WHERE id = ? FOR UPDATE',
      [propertyId]
    );
    if (propertyRows.length === 0) throw new PaymentError(404, 'Property not found.');
    checkPaymentAllowed(propertyRows[0], paymentAmount);

    await connection.execute(
      'INSERT INTO tax_payments (property_id, amount, payment_date, status) VALUES (?, ?, ?, ?)',
      [propertyId, paymentAmount, payment_date, 'Paid']
    );
    await connection.execute('UPDATE properties SET tax_status = ? WHERE id = ?', ['Paid', propertyId]);
    await connection.commit();

    return res.json({ success: true, message: 'Payment recorded successfully.' });
  } catch (error) {
    if (connection) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error('Tax payment rollback error:', rollbackError);
      }
    }
    if (error instanceof PaymentError) return res.status(error.status).json({ message: error.message });
    console.error('Tax payment error:', error);
    return res.status(500).json({ message: 'Unable to record payment.' });
  } finally {
    if (connection) connection.release();
  }
});

module.exports = router;
