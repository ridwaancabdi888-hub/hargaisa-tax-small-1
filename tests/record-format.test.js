const test = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { formatDateOnly, createPropertyPopup } = require('../public/js/record-format');

// Minimal DOM stand-in: elements keep their children, text nodes their text,
// and nothing is ever parsed as HTML.
function fakeDocument() {
  return {
    createElement(tagName) {
      return {
        tagName,
        children: [],
        textContent: '',
        appendChild(child) {
          this.children.push(child);
          return child;
        }
      };
    },
    createTextNode(text) {
      return { nodeType: 3, text };
    }
  };
}

const payload = '<img src=x onerror="alert(1)">';

test('map popups hold property details as text, not markup', () => {
  const popup = createPropertyPopup({
    property_code: payload,
    owner_name: `Asha ${payload}`,
    district: 'Koodbuur',
    property_type: 'House',
    tax_amount: '120.5',
    tax_status: '<b>Paid</b>'
  }, fakeDocument());

  const lines = popup.children.map((line) => [line.children[0].textContent, line.children[1].text]);
  assert.deepEqual(lines, [
    ['Property ID: ', payload],
    ['Owner: ', `Asha ${payload}`],
    ['District: ', 'Koodbuur'],
    ['Type: ', 'House'],
    ['Tax Amount: ', '$120.50'],
    ['Status: ', 'Unpaid']
  ]);
});

test('payment dates keep their calendar day in every time zone', () => {
  assert.equal(formatDateOnly('2026-08-01', 'en-US'), '8/1/2026');
  assert.equal(formatDateOnly('2026-08-01T00:00:00.000Z', 'en-US'), '8/1/2026');
  assert.equal(formatDateOnly('2026-02-30', 'en-US'), '');
  assert.equal(formatDateOnly(null, 'en-US'), '');
  assert.equal(formatDateOnly('not a date', 'en-US'), '');
});

test('the tax page and the map no longer build user data into HTML strings', async () => {
  const tax = await readFile(resolve(__dirname, '../public/js/tax.js'), 'utf8');
  const map = await readFile(resolve(__dirname, '../public/js/map.js'), 'utf8');
  assert.doesNotMatch(tax, /\$\{row\.(owner_name|property_code)\}/);
  assert.match(tax, /appendTextCell\(tableRow, row\.owner_name\)/);
  assert.doesNotMatch(map, /\$\{property\.(owner_name|property_code|district)\}/);
  assert.match(map, /bindPopup\(createPropertyPopup\(property\)\)/);

  for (const page of ['tax.html', 'map.html']) {
    const html = await readFile(resolve(__dirname, '../public', page), 'utf8');
    assert.ok(
      html.indexOf('js/record-format.js') !== -1 && html.indexOf('js/record-format.js') < html.indexOf(`js/${page.replace('.html', '.js')}`),
      `${page} loads record-format.js before its page script`
    );
  }
  const taxHtml = await readFile(resolve(__dirname, '../public/tax.html'), 'utf8');
  assert.ok(taxHtml.indexOf('js/table-renderer.js') < taxHtml.indexOf('js/tax.js'));
});
