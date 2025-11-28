// forecast-service/index.js
require('dotenv').config();
const express = require('express');
const axios = require('axios');
const bodyParser = require('body-parser');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(bodyParser.json({ limit: '512kb' }));

const PORT = process.env.PORT || 10001;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'models/gemini-1.5-flash';

if (!GEMINI_API_KEY) {
  console.error('GEMINI_API_KEY missing in environment. Exiting.');
  process.exit(1);
}

// Health
app.get('/', (req, res) => res.json({ status: 'ok', service: 'forecast-service' }));

// Main endpoint
// Expects body: { shopId?, summaryText?, prediction?: { /* any numeric result from your model */ } }
// We'll prefer summaryText if provided, otherwise we build a short prompt using prediction
app.post('/summarize', async (req, res) => {
  try {
    const { shopId, summaryText, prediction } = req.body;

    // Build prompt
    let prompt;
    if (summaryText && typeof summaryText === 'string') {
      prompt = `Convert the following shop forecast data into a concise, practical, shopkeeper-friendly recommendation in plain Hindi/English (keep English). Keep it <= 90 words, with bullet-like sentences. Use simple actionable lines.\n\nDATA:\n${summaryText}\n\nReturn output as plain text (no JSON).`;
    } else {
      // Fallback: serialize numeric prediction
      prompt = `You are a helpful assistant. Given this model output, write 3 short actionable lines for the shopkeeper: what to stock more, what to reduce, and a top product suggestion.\n\nMODEL_OUTPUT:\n${JSON.stringify(prediction || {}, null, 2)}\n\nReturn short human text.`;
    }

    // Call Gemini REST API
    // Use the "generateText" style REST call: POST to generativelanguage.googleapis.com/v1beta/models/<model>:generateText
    // NOTE: endpoint shape may change; this works with key in query param.
    const url = `https://generativelanguage.googleapis.com/v1beta/${GEMINI_MODEL}:generateText?key=${GEMINI_API_KEY}`;

    const payload = {
      // A conservative prompt -> simple text
      prompt: {
        text: prompt
      },
      // You can tweak temperature/length
      temperature: 0.2,
      maxOutputTokens: 200
    };

    const resp = await axios.post(url, payload, {
      headers: { 'Content-Type': 'application/json' },
      timeout: 30_000
    });

    // Parse the text from the returned structure
    // Response shape example: { data: { candidates: [{ content: '...' }] } }
    let text = '';
    if (resp.data) {
      // v1beta response may include "candidates" or "output" depending on model; try common places
      if (resp.data.candidates && resp.data.candidates[0] && resp.data.candidates[0].content) {
        text = resp.data.candidates[0].content;
      } else if (resp.data.output && resp.data.output[0] && resp.data.output[0].content) {
        text = resp.data.output[0].content;
      } else if (resp.data.candidates && resp.data.candidates[0] && resp.data.candidates[0].message) {
        text = resp.data.candidates[0].message;
      } else {
        text = JSON.stringify(resp.data).slice(0, 1500);
      }
    }

    // Clean result
    text = String(text).trim();

    return res.json({ ok: true, summary: text });
  } catch (err) {
    console.error('Gemini call error', err?.response?.data || err.message || err);
    return res.status(500).json({ ok: false, error: 'Summarize failed', details: err?.response?.data || err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Forecast service listening on ${PORT}`);
});
