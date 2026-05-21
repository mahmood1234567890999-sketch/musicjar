require('dotenv').config();
const express = require('express');
const path = require('path');
const app = express();

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ── iTunes: track metadata + artwork ──
app.get('/api/track', async (req, res) => {
  const q = req.query.q;
  if (!q) return res.status(400).json({ error: 'missing query' });
  try {
    const data = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&limit=8&media=music`
    ).then(r => r.json());
    res.json(data);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── YouTube search: scrape first video ID (no API key needed) ──
app.get('/api/yt-search', async (req, res) => {
  const q = req.query.q;
  if (!q) return res.status(400).json({ error: 'missing query' });
  try {
    // Use YouTube's own search page and extract first videoId
    const html = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(q + ' official audio')}`,
      { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36', 'Accept-Language': 'en-US,en;q=0.9' } }
    ).then(r => r.text());

    // Extract videoIds from ytInitialData
    const match = html.match(/"videoId":"([A-Za-z0-9_-]{11})"/g);
    if (!match) return res.status(404).json({ error: 'no results' });

    // Deduplicate and return top 5
    const ids = [...new Set(match.map(m => m.match(/"videoId":"([A-Za-z0-9_-]{11})"/)[1]))].slice(0, 5);
    res.json({ ids });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── lrclib.net: synced lyrics with timestamps ──
app.get('/api/lyrics', async (req, res) => {
  const { artist, title, duration } = req.query;
  if (!artist || !title) return res.status(400).json({ error: 'missing params' });

  // Try 1: lrclib search (returns synced LRC)
  try {
    const url = `https://lrclib.net/api/search?artist_name=${encodeURIComponent(artist)}&track_name=${encodeURIComponent(title)}`;
    const results = await fetch(url, {
      headers: { 'Lrclib-Client': 'musicjar/1.0 (local app)' }
    }).then(r => r.json());

    if (Array.isArray(results) && results.length > 0) {
      const synced = results.find(r => r.syncedLyrics);
      const plain  = results.find(r => r.plainLyrics);

      if (synced?.syncedLyrics) {
        return res.json({ lrc: synced.syncedLyrics, synced: true, source: 'lrclib' });
      }
      if (plain?.plainLyrics) {
        const lines = plain.plainLyrics.split('\n').map(l => l.trim()).filter(Boolean);
        return res.json({ lines, synced: false, source: 'lrclib-plain' });
      }
    }
  } catch(e) { console.error('lrclib search error:', e.message); }

  // Try 2: lrclib get (exact match)
  try {
    const url2 = `https://lrclib.net/api/get?artist_name=${encodeURIComponent(artist)}&track_name=${encodeURIComponent(title)}${duration ? '&duration='+duration : ''}`;
    const track = await fetch(url2, {
      headers: { 'Lrclib-Client': 'musicjar/1.0 (local app)' }
    }).then(r => r.json());

    if (track.syncedLyrics) {
      return res.json({ lrc: track.syncedLyrics, synced: true, source: 'lrclib-get' });
    }
    if (track.plainLyrics) {
      const lines = track.plainLyrics.split('\n').map(l => l.trim()).filter(Boolean);
      return res.json({ lines, synced: false, source: 'lrclib-plain-get' });
    }
  } catch(e) {}

  // Try 3: lyrics.ovh fallback
  try {
    const data = await fetch(
      `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`
    ).then(r => r.json());
    if (data.lyrics?.trim().length > 30) {
      const lines = data.lyrics.split('\n').map(l => l.trim()).filter(l => l.length > 0);
      return res.json({ lines, synced: false, source: 'lyrics.ovh' });
    }
  } catch {}

  res.status(404).json({ error: 'لم يتم العثور على الكلمات — جرب كتابة الاسم بالإنجليزي بدقة' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('\n🎵 Music Jar شغّال!');
  console.log(`👉 افتح المتصفح على: http://localhost:${PORT}\n`);
});

// ── CarPlay route ──
app.get('/carplay', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'carplay.html'));
});
