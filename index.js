const axios = require('axios');
const { Pool } = require('pg');
const coins = require('./futures');

// PostgreSQL connection using Render's internal DATABASE_URL
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }, // Required for Render PostgreSQL
});

pool.connect((err) => {
  if (err) {
    console.error('❌ Error connecting to the database:', err);
    process.exit(1);
  }
  console.log('✅ Connected to Render PostgreSQL database.');
});

const fetchAndInsertCryptos = async () => {
  console.log(`\n🕐 [${new Date().toISOString()}] Running fetch job...`);
  const client = await pool.connect();

  try {
    // Fetch from BitMart API
    const response = await axios.get('https://api-cloud.bitmart.com/spot/v1/ticker');
    const { data } = response.data;

    if (!data || !data.tickers) {
      console.error('❌ No tickers found in API response.');
      return;
    }

    // Filter for desired coins
    const filteredTickers = data.tickers.filter((ticker) =>
      coins.includes(ticker.symbol)
    );

    if (filteredTickers.length === 0) {
      console.log('⚠️ No matching cryptocurrencies found.');
      return;
    }

    // Validate rows
    const validTickers = filteredTickers.filter((ticker) => {
      const valid = !isNaN(parseFloat(ticker.last_price));
      if (!valid) console.warn(`⚠️ Invalid data for ${ticker.symbol}: ${ticker.last_price}`);
      return valid;
    });

    if (validTickers.length === 0) {
      console.log('⚠️ No valid data to insert.');
      return;
    }

    // Bulk insert using PostgreSQL unnest
    const symbols = validTickers.map((t) => t.symbol);
    const prices = validTickers.map((t) => parseFloat(t.last_price));
    const volumes = validTickers.map((t) => parseFloat(t.quote_volume_24h) || 0);

    const sql = `
      INSERT INTO hourprices (symbol, price, volume)
      SELECT * FROM unnest($1::text[], $2::float[], $3::float[])
    `;

    const result = await client.query(sql, [symbols, prices, volumes]);
    console.log(`✅ Inserted ${result.rowCount} rows into hourprices.`);

  } catch (error) {
    console.error('❌ Error:', error.message);
  } finally {
    client.release();
  }
};

// Run immediately, then every 30 minutes
fetchAndInsertCryptos();
setInterval(fetchAndInsertCryptos, 1800000);

console.log('🚀 BitMart price fetcher started. Running every 30 minutes.');