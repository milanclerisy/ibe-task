'use strict';

const { QueryTypes } = require('sequelize');

async function resolveHotels({ ibeHotelIds = [] }, sequelize, transaction) {
  const resolved = [];

  // Direct IBE hotel ID (hotels.id)
  for (const ibeHotelId of ibeHotelIds) {
    const rows = await sequelize.query(
      `SELECT id FROM hotels WHERE id = :ibeHotelId AND status = 'active'`,
      { replacements: { ibeHotelId }, type: QueryTypes.SELECT, transaction },
    );
    const label = `ibeHotelId=${ibeHotelId}`;
    if (!rows.length) throw new Error(`No hotel found for ${label}`);
    resolved.push({ hotelId: Number(rows[0].id), label });
  }

  // De-dupe: same hotel id given more than once
  const seen = new Map();
  for (const r of resolved) if (!seen.has(r.hotelId)) seen.set(r.hotelId, r);
  return [...seen.values()];
}

module.exports = { resolveHotels };
