// This script loads property coordinates and places markers on the Leaflet map.
const map = L.map('map').setView([9.5600, 44.0520], 12);
const { fetchJson } = window.HargeisaApi;

L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; OpenStreetMap contributors'
}).addTo(map);

// Leaflet treats a popup string as HTML, so the popup is built as DOM text.
const { createPropertyPopup } = window.HargeisaFormat;

async function loadMapProperties() {
  try {
    const properties = window.HargeisaDemo?.enabled
      ? window.HargeisaDemo.getProperties()
      : await fetchJson('/api/properties');

    properties.forEach((property) => {
      const latitude = Number(property.latitude);
      const longitude = Number(property.longitude);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;

      const color = property.tax_status === 'Paid' ? 'green' : 'red';
      const marker = L.marker([latitude, longitude]).addTo(map);
      marker.bindPopup(createPropertyPopup(property));

      const circle = L.circleMarker([latitude, longitude], {
        radius: 10,
        color,
        fillColor: color,
        fillOpacity: 0.9
      }).addTo(map);
      circle.bindPopup(createPropertyPopup(property));
    });
  } catch (error) {
    console.error('Map data error:', error);
  }
}

function checkLogin() {
  const user = JSON.parse(localStorage.getItem('adminUser') || 'null');
  if (!user) window.location.href = 'index.html';
}

const logoutBtn = document.getElementById('logoutBtn');
logoutBtn.addEventListener('click', (event) => {
  event.preventDefault();
  localStorage.removeItem('adminUser');
  window.location.href = 'index.html';
});

checkLogin();
loadMapProperties();
