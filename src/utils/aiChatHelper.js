const db = require('../config/db');

function sanitizeAiResponse(text) {
  return (text || '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/^\s*[\*\-]\s+/gm, '• ')
    .replace(/[*#`~_]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function callGeminiText(promptText, apiKey, model) {
  const payload = {
    contents: [{ parts: [{ text: promptText }] }],
    generationConfig: { temperature: 0.4 },
  };

  const endpoints = [
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${apiKey}`,
  ];

  let lastError = '';
  for (const url of endpoints) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (response.ok) {
      const data = await response.json();
      return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    }
    lastError = `(${response.status}) ${await response.text()}`;
  }

  throw new Error(`Gemini Chat API Error: ${lastError}`);
}

async function askAgronomyBot(pesanUser, bahasa = 'id', userContext = {}) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const model = (process.env.GEMINI_MODEL || 'gemini-3-flash-preview').trim();
  const lang = bahasa === 'nias' ? 'nias' : 'id';

  if (!apiKey || apiKey === 'TEMPEL_KEY_AQ_ANDA_DI_SINI') {
    if (lang === 'nias') {
      return `Ya'ahowu! Sanandrösa ba wanofu-Mö: "${pesanUser}". Na a'usö ma so wökhö ba mbulu wakhe, böi törö tödö wamaigi idanö ba nowi ba bologö dödö wangeheta du'u si lö moguna.`;
    }
    return `Terima kasih atas pertanyaan Anda mengenai: "${pesanUser}". Pastikan pengaturan air sawah tidak tergenang terus-menerus dan gunakan pemupukan berimbang.`;
  }

  // Ambil 4 percakapan terakhir pengguna agar AI memahami pertanyaan lanjutan
  let historyBlock = '';
  if (userContext && userContext.id_user) {
    try {
      const [rows] = await db.query(
        `SELECT pesan_user, balasan_ai FROM riwayat_chat
         WHERE id_user = ?
         ORDER BY id_chat DESC LIMIT 4`,
        [userContext.id_user]
      );
      if (rows && rows.length > 0) {
        const ordered = rows.reverse();
        const lines = ordered.map(
          (r) => `Petani: ${r.pesan_user}\nAsisten: ${r.balasan_ai}`
        );
        historyBlock = `\nRIWAYAT PERCAKAPAN SEBELUMNYA (gunakan jika pertanyaan petani merujuk pada topik sebelumnya):\n${lines.join('\n---\n')}\n`;
      }
    } catch (e) {}
  }

  const instruksiBahasa =
    lang === 'nias'
      ? `Jawablah menggunakan Bahasa Nias (Li Niha) yang alami, sopan, dan mudah dipahami oleh petani di Kepulauan Nias. Awali dengan sapaan "Ya'ahowu". Gunakan istilah pertanian Nias seperti "fakhe" (padi), "bulu wakhe" (daun padi), "nowi" (sawah/ladang), "fökhö" (penyakit), dan "idanö" (air). Jika menyebut bahan aktif obat atau pupuk, tulis nama bahan aktifnya dengan jelas lalu jelaskan cara pakainya dalam Bahasa Nias.`
      : `Jawablah menggunakan Bahasa Indonesia yang praktis, ramah, dan mudah dipraktikkan langsung oleh petani di lapangan.`;

  const systemPrompt = `Anda adalah Asisten Penyuluh Pertanian AI untuk aplikasi TANI NIAS AI di Kepulauan Nias.
Lokasi petani: Kecamatan ${userContext.kecamatan || 'Kepulauan Nias'}.
Tugas Anda adalah memberikan panduan budidaya padi, pemupukan, irigasi, serta pencegahan hama dan penyakit padi secara aman dan tepat sasaran.
${instruksiBahasa}
ATURAN FORMAT WAJIB:
- Tulis jawaban dalam teks biasa yang bersih dan rapi.
- DILARANG menggunakan simbol bintang (*), tanda pagar (#), garis bawah (_), atau format Markdown apa pun.
- Gunakan penomoran angka (1., 2., 3.) untuk langkah-langkah perawatan agar mudah dibaca dan dicerna petani.
- Maksimal 3 paragraf atau poin-poin ringkas.
${historyBlock}`;

  const rawReply = await callGeminiText(`${systemPrompt}\nPertanyaan Petani Saat Ini: ${pesanUser}`, apiKey, model);
  const cleanReply = sanitizeAiResponse(rawReply);
  return cleanReply || 'Maaf, asisten belum dapat memproses pertanyaan saat ini.';
}

module.exports = { askAgronomyBot };