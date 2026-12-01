// ============================================
// Property Management Routes
// ============================================
const express = require('express');
const db = require('../config/database');
const demoStore = require('../data/demoStore');
const {
  escapeLike,
  normalizeNewProperty,
  normalizePropertyUpdates,
  normalizeSearchTerm,
  parsePositiveInteger
} = require('../lib/validation');

const router = express.Router();
const isDemo = () => process.env.VERCEL || process.env.DEMO_MODE === 'true';

// property_code is UNIQUE in MySQL (case-insensitive collation); the demo
// store follows the same rule.
function demoCodeTaken(code, exceptId) {
  const wanted = code.toLowerCase();
  return demoStore.properties.some((item) =>
    item.id !== exceptId && String(item.property_code).toLowerCase() === wanted
  );
}

function duplicateCodeResponse(res, code) {
  return res.status(409).json({ message: `Property code ${code} is already in use.` });
}

// GET /api/properties
router.get('/properties', async (req, res) => {
  const search = normalizeSearchTerm(req.query.search);
  if (search === null) return res.status(400).json({ message: 'Search must be a single text value.' });
  const searchTerm = search.toLowerCase();

  if (isDemo()) {
    const rows = !searchTerm
      ? demoStore.properties
      : demoStore.properties.filter((property) =>
          [property.property_code, property.owner_name, property.district, property.property_type]
            .some((value) => String(value).toLowerCase().includes(searchTerm))
        );
    return res.json(rows);
  }

  try {
    let query = 'SELECT * FROM properties ORDER BY created_at DESC';
    let params = [];
    if (searchTerm) {
      query = `SELECT * FROM properties
        WHERE property_code LIKE ? ESCAPE '!' OR owner_name LIKE ? ESCAPE '!'
          OR district LIKE ? ESCAPE '!' OR property_type LIKE ? ESCAPE '!'
        ORDER BY created_at DESC`;
      const value = `%${escapeLike(searchTerm)}%`;
      params = [value, value, value, value];
    }
    const [rows] = await db.execute(query, params);
    return res.json(rows);
  } catch (error) {
    console.error('Get properties error:', error);
    return res.status(500).json({ message: 'Unable to get properties.' });
  }
});

// GET /api/properties/:id
router.get('/properties/:id', async (req, res) => {
  const id = parsePositiveInteger(req.params.id);
  if (id === null) return res.status(400).json({ message: 'Property ID must be a positive integer.' });

  if (isDemo()) {
    const property = demoStore.properties.find((item) => item.id === id);
    return property ? res.json(property) : res.status(404).json({ message: 'Property not found.' });
  }

  try {
    const [rows] = await db.execute('SELECT * FROM properties WHERE id = ?', [id]);
    if (rows.length === 0) return res.status(404).json({ message: 'Property not found.' });
    return res.json(rows[0]);
  } catch (error) {
    console.error('Get property by id error:', error);
    return res.status(500).json({ message: 'Unable to get property.' });
  }
});

// POST /api/properties
router.post('/properties', async (req, res) => {
  const { values: fields, error: validationError } = normalizeNewProperty(req.body);
  if (validationError) return res.status(400).json({ message: validationError });

  if (isDemo()) {
    const code = fields.property_code || `HPT-${Date.now()}`;
    if (demoCodeTaken(code)) return duplicateCodeResponse(res, code);
    const newProperty = {
      id: demoStore.properties.length ? Math.max(...demoStore.properties.map((item) => item.id)) + 1 : 1,
      ...fields,
      property_code: code,
      created_at: new Date().toISOString()
    };
    demoStore.properties.unshift(newProperty);
    return res.status(201).json(newProperty);
  }

  const code = fields.property_code || `HPT-${Date.now()}`;
  try {
    const [result] = await db.execute(
      `INSERT INTO properties (property_code, owner_name, phone, district, property_type, tax_amount, tax_status, latitude, longitude)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [code, fields.owner_name, fields.phone, fields.district, fields.property_type,
        fields.tax_amount, fields.tax_status, fields.latitude, fields.longitude]
    );
    const [rows] = await db.execute('SELECT * FROM properties WHERE id = ?', [result.insertId]);
    return res.status(201).json(rows[0]);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return duplicateCodeResponse(res, code);
    console.error('Create property error:', error);
    return res.status(500).json({ message: 'Unable to create property.' });
  }
});

// PUT /api/properties/:id
router.put('/properties/:id', async (req, res) => {
  const id = parsePositiveInteger(req.params.id);
  if (id === null) return res.status(400).json({ message: 'Property ID must be a positive integer.' });
  const { values: fields, error: validationError } = normalizePropertyUpdates(req.body);
  if (validationError) return res.status(400).json({ message: validationError });

  if (isDemo()) {
    const index = demoStore.properties.findIndex((item) => item.id === id);
    if (index === -1) return res.status(404).json({ message: 'Property not found.' });
    if (fields.property_code && demoCodeTaken(fields.property_code, id)) {
      return duplicateCodeResponse(res, fields.property_code);
    }
    demoStore.properties[index] = { ...demoStore.properties[index], ...fields, id };
    return res.json(demoStore.properties[index]);
  }

  try {
    const entries = Object.entries(fields);
    const assignments = entries.map(([field]) => `${field} = ?`).join(', ');
    const [result] = await db.execute(
      `UPDATE properties SET ${assignments} WHERE id = ?`,
      [...entries.map(([, value]) => value), id]
    );
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Property not found.' });
    const [rows] = await db.execute('SELECT * FROM properties WHERE id = ?', [id]);
    return res.json(rows[0]);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return duplicateCodeResponse(res, fields.property_code);
    console.error('Update property error:', error);
    return res.status(500).json({ message: 'Unable to update property.' });
  }
});

// DELETE /api/properties/:id
router.delete('/properties/:id', async (req, res) => {
  const id = parsePositiveInteger(req.params.id);
  if (id === null) return res.status(400).json({ message: 'Property ID must be a positive integer.' });

  if (isDemo()) {
    const index = demoStore.properties.findIndex((item) => item.id === id);
    if (index === -1) return res.status(404).json({ message: 'Property not found.' });
    demoStore.properties.splice(index, 1);
    return res.json({ success: true, message: 'Property deleted successfully.' });
  }

  try {
    const [result] = await db.execute('DELETE FROM properties WHERE id = ?', [id]);
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Property not found.' });
    return res.json({ success: true, message: 'Property deleted successfully.' });
  } catch (error) {
    console.error('Delete property error:', error);
    return res.status(500).json({ message: 'Unable to delete property.' });
  }
});

module.exports = router;
