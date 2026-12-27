// This script loads tax records and records new payments.
const propertySelect = document.getElementById('propertySelect');
const paymentForm = document.getElementById('paymentForm');
const taxTableBody = document.getElementById('taxTableBody');
const logoutBtn = document.getElementById('logoutBtn');
const paymentMessage = document.getElementById('paymentMessage');
const { fetchJson } = window.HargeisaApi;
const { appendTextCell, appendStatusCell, appendEmptyRow } = window.HargeisaTable;
const { formatDateOnly } = window.HargeisaFormat;

function showMessage(message, type = 'success') {
  paymentMessage.textContent = message;
  paymentMessage.className = `form-message ${type}`;
}

function checkLogin() {
  const user = JSON.parse(localStorage.getItem('adminUser') || 'null');
  if (!user) window.location.href = 'index.html';
}

logoutBtn.addEventListener('click', (event) => {
  event.preventDefault();
  localStorage.removeItem('adminUser');
  window.location.href = 'index.html';
});

async function loadPropertiesForPayment() {
  try {
    const data = window.HargeisaDemo?.enabled
      ? window.HargeisaDemo.getProperties()
      : await fetchJson('/api/properties');

    // Only unpaid taxes can be paid; the amount is filled in from the tax due.
    const unpaid = data.filter((property) => property.tax_status !== 'Paid');
    propertySelect.innerHTML = unpaid.length
      ? '<option value="">Select property</option>'
      : '<option value="">All taxes are paid</option>';
    unpaid.forEach((property) => {
      const option = document.createElement('option');
      option.value = property.id;
      option.dataset.taxAmount = String(property.tax_amount);
      option.textContent = `${property.property_code} - ${property.owner_name} ($${Number(property.tax_amount).toFixed(2)})`;
      propertySelect.appendChild(option);
    });
  } catch (error) {
    console.error('Property select load error:', error);
    showMessage(error.message || 'Unable to load properties.', 'error');
  }
}

async function loadTaxRecords() {
  try {
    const data = window.HargeisaDemo?.enabled
      ? window.HargeisaDemo.getTaxes()
      : await fetchJson('/api/taxes');

    taxTableBody.replaceChildren();
    if (!data.length) {
      appendEmptyRow(taxTableBody, 5, 'No tax records yet.');
      return;
    }

    // Owner names and property codes are user input: render them as text,
    // as the properties and reports tables already do.
    data.forEach((row) => {
      const tableRow = document.createElement('tr');
      appendTextCell(tableRow, row.property_code);
      appendTextCell(tableRow, row.owner_name);
      appendTextCell(tableRow, `$${Number(row.tax_amount).toFixed(2)}`);
      appendStatusCell(tableRow, row.tax_status);
      appendTextCell(tableRow, row.payment_date ? formatDateOnly(row.payment_date) || 'Not paid' : 'Not paid');
      taxTableBody.appendChild(tableRow);
    });
  } catch (error) {
    console.error('Tax record load error:', error);
    showMessage(error.message || 'Unable to load tax records.', 'error');
  }
}

propertySelect.addEventListener('change', () => {
  const taxAmount = propertySelect.selectedOptions[0]?.dataset.taxAmount;
  if (taxAmount) document.getElementById('paymentAmount').value = Number(taxAmount).toFixed(2);
});

paymentForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const propertyId = propertySelect.value;
  const amount = document.getElementById('paymentAmount').value;
  const paymentDate = document.getElementById('paymentDate').value;

  if (!propertyId || !amount || !paymentDate) {
    showMessage('Please select property, amount and payment date.', 'error');
    return;
  }

  try {
    if (window.HargeisaDemo?.enabled) {
      window.HargeisaDemo.recordPayment(propertyId, amount, paymentDate);
    } else {
      await fetchJson('/api/taxes/pay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ property_id: propertyId, amount, payment_date: paymentDate })
      });
    }

    showMessage('Payment recorded successfully.', 'success');
    paymentForm.reset();
    loadTaxRecords();
    loadPropertiesForPayment();
  } catch (error) {
    console.error('Payment submit error:', error);
    showMessage(error.message || 'Unable to record payment.', 'error');
  }
});

checkLogin();
loadPropertiesForPayment();
loadTaxRecords();
