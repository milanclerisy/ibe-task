'use strict';

const { QueryTypes } = require('sequelize');

async function resolveHotels({ pairs, siteUrls, ibeHotelIds = [] }, sequelize, transaction) {
  const resolved = [];

  // Method A: snt_hotel_id + region (unique pair per hotel)
  for (const { sntHotelId, region } of pairs) {
    const rows = await sequelize.query(
      `SELECT s.hotel_id
         FROM hotels_settings s
         JOIN hotels_settings r
           ON r.hotel_id = s.hotel_id
          AND r.attribute_code = 'region'
          AND lower(r.attribute_value) = lower(:region)
         JOIN hotels h ON h.id = s.hotel_id AND h.status = 'active'
        WHERE s.attribute_code = 'snt_hotel_id'
          AND s.attribute_value = :sntHotelId`,
      { replacements: { region, sntHotelId }, type: QueryTypes.SELECT, transaction },
    );
    const ids = [...new Set(rows.map(r => Number(r.hotel_id)))];
    const label = `snt_hotel_id=${sntHotelId}, region=${region}`;
    if (ids.length === 0) throw new Error(`No hotel found for ${label}`);
    if (ids.length > 1) {
      console.warn(
        `⚠️  Duplicate data: ${label} matched ${ids.length} hotels (${ids.join(', ')}) — all will be processed.`,
      );
      for (const id of ids) resolved.push({ hotelId: id, label });
    } else {
      resolved.push({ hotelId: ids[0], label });
    }
  }

  // Method B: IBE site URL (protocol- and trailing-slash-insensitive)
  for (const url of siteUrls) {
    const rows = await sequelize.query(
      `SELECT DISTINCT hs.hotel_id FROM hotels_settings hs
         JOIN hotels h ON h.id = hs.hotel_id AND h.status = 'active'
        WHERE hs.attribute_code = 'siteurl'
          AND regexp_replace(regexp_replace(lower(hs.attribute_value), '^https?://', ''), '/+$', '')
            = regexp_replace(regexp_replace(lower(:url), '^https?://', ''), '/+$', '')`,
      { replacements: { url }, type: QueryTypes.SELECT, transaction },
    );
    const ids = [...new Set(rows.map(r => Number(r.hotel_id)))];
    const label = `siteUrl=${url}`;
    if (ids.length === 0) throw new Error(`No hotel found for ${label}`);
    if (ids.length > 1)
      throw new Error(`Ambiguous: ${label} matched hotel ids ${ids.join(', ')}`);
    resolved.push({ hotelId: ids[0], label });
  }

  // Method C: direct IBE hotel ID — bypasses snt_hotel_id/region lookup entirely
  for (const ibeHotelId of ibeHotelIds) {
    const rows = await sequelize.query(
      `SELECT id FROM hotels WHERE id = :ibeHotelId AND status = 'active'`,
      { replacements: { ibeHotelId }, type: QueryTypes.SELECT, transaction },
    );
    const label = `ibeHotelId=${ibeHotelId}`;
    if (!rows.length) throw new Error(`No hotel found for ${label}`);
    resolved.push({ hotelId: Number(rows[0].id), label });
  }

  // De-dupe: same hotel given via multiple methods
  const seen = new Map();
  for (const r of resolved) if (!seen.has(r.hotelId)) seen.set(r.hotelId, r);
  return [...seen.values()];
}

module.exports = { resolveHotels };
