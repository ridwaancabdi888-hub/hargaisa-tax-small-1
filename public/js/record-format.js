// Formatting helpers shared by the tax page and the map. Property details come
// from user input (owner names, codes, districts), so they are always written
// as text nodes, never as HTML.
(function initializeRecordFormat(root, factory) {
  const format = factory();
  if (typeof module === 'object' && module.exports) module.exports = format;
  if (root) root.HargeisaFormat = format;
})(typeof window !== 'undefined' ? window : null, function createRecordFormat() {
  // payment_date is a DATE: "2026-08-01" (demo data) or, from mysql2, a
  // midnight timestamp such as "2026-08-01T00:00:00.000Z". Parsing that with
  // new Date() and showing it in the viewer's time zone moved the day back
  // by one west of UTC, so only the calendar date is used.
  function formatDateOnly(value, locale) {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ''));
    if (!match) return '';
    const [, year, month, day] = match.map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return '';
    return date.toLocaleDateString(locale, { timeZone: 'UTC' });
  }

  function createPropertyPopup(property, doc = globalThis.document) {
    const container = doc.createElement('div');
    const status = property.tax_status === 'Paid' ? 'Paid' : 'Unpaid';
    const lines = [
      ['Property ID', property.property_code],
      ['Owner', property.owner_name],
      ['District', property.district],
      ['Type', property.property_type],
      ['Tax Amount', `$${Number(property.tax_amount).toFixed(2)}`],
      ['Status', status]
    ];
    lines.forEach(([label, value]) => {
      const line = doc.createElement('div');
      const name = doc.createElement('b');
      name.textContent = `${label}: `;
      line.appendChild(name);
      line.appendChild(doc.createTextNode(value == null ? '' : String(value)));
      container.appendChild(line);
    });
    return container;
  }

  return Object.freeze({ formatDateOnly, createPropertyPopup });
});
