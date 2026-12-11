const fs = require('fs');

function cleanText(str) {
  return (str || '').replace(/[*#`~_]/g, '').trim();
}

async function analyzeRiceLeaf(filePath, mimeType) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const model = (process.env.GEMINI_MODEL || 'gemini-3-flash-preview').trim();

  if (!apiKey || apiKey === 'TEMPEL_KEY_AQ_ANDA_DI_SINI') {
    return {
      kode_penyakit: 'P01',
      akurasi_ai: 88.5,
      analisis_singkat:
        'Mode Simulasi: Terdeteksi pola bercak belah ketupat khas Penyakit Blast. Isi GEMINI_API_KEY di .env untuk analisis AI langsung.',
      is_simulated: true,
    };
  }

  const imageBase64 = fs.readFileSync(filePath).toString('base64');

  const prompt = `Anda adalah pakar agronomi dan patologi tanaman padi di Kepulauan Nias.
LANGKAH 1 - VALIDASI OBJEK (WAJIB):
Periksa terlebih dahulu apakah foto ini benar-benar menampilkan tanaman padi (daun, batang, pelepah, atau rumpun padi di sawah).
Jika gambar berupa tangkapan layar HP (screenshot), teks, wajah/tangan manusia, benda dalam ruangan, dinding, hewan, rumput liar non-padi, atau foto terlalu gelap/buram sehingga helai padi tidak terlihat jelas, Anda WAJIB menjawab kode_penyakit "UNKNOWN" dengan akurasi_ai 0.

LANGKAH 2 - KLASIFIKASI (Hanya jika valid tanaman padi):
Pilih SATU kode yang paling sesuai:
- P00: Tanaman Sehat (daun hijau segar merata, tidak ada bercak, garis kering, atau serangan hama)
- P01: Penyakit Blast / Patah Leher (bercak berbentuk belah ketupat/mata dengan pusat abu-abu dan tepi cokelat)
- P02: Hawar Daun Bakteri / Kresek (garis basah kekuningan dari ujung atau tepi daun yang mengering putih keabu-abuan)
- P03: Bercak Cokelat / Brown Spot (banyak bercak bulat atau lonjong cokelat tua tersebar seperti biji wijen)
- P04: Penyakit Tungro (daun muda menguning hingga jingga dari ujung disertai tanaman kerdil)
- P05: Hama Wereng Batang Cokelat (daun menguning lalu mengering kecokelatan seperti terbakar/hopperburn dari pangkal)
- P06: Penggerek Batang Padi / Sundep & Beluk (pucuk daun tengah mati mengering kecokelatan atau malai hampa putih)
- P07: Hawar Pelepah Daun (bercak oval besar abu-abu kehijauan dengan tepi cokelat pada pelepah/batang bawah)
- P08: Kekurangan Unsur Hara / Pupuk (daun tua menguning merata dari ujung akibat kurang Nitrogen atau tepi daun mengering kemerahan akibat kurang Kalium, tanpa bercak infeksi)
- UNKNOWN: Bukan tanaman padi atau gambar tidak jelas

Balas HANYA dalam format JSON valid tanpa markdown dengan struktur:
{
  "kode_penyakit": "P00|P01|P02|P03|P04|P05|P06|P07|P08|UNKNOWN",
  "akurasi_ai": 0,
  "analisis_singkat": "Penjelasan visual singkat dalam Bahasa Indonesia biasa tanpa simbol bintang atau markdown"
}`;

  const payload = {
    contents: [
      {
        parts: [
          { text: prompt },
          { inline_data: { mime_type: mimeType, data: imageBase64 } },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.15,
      responseMimeType: 'application/json',
    },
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
      const rawText = (data.candidates?.[0]?.content?.parts?.[0]?.text || '{}')
        .replace(/```json/gi, '')
        .replace(/```/g, '')
        .trim();
      const parsed = JSON.parse(rawText);
      const kode = (parsed.kode_penyakit || 'UNKNOWN').toUpperCase();
      return {
        kode_penyakit: kode,
        akurasi_ai: kode === 'UNKNOWN' ? 0 : Math.min(100, Math.max(0, Number(parsed.akurasi_ai) || 0)),
        analisis_singkat: cleanText(parsed.analisis_singkat) || 'Analisis selesai.',
        is_simulated: false,
      };
    }
    lastError = `(${response.status}) ${await response.text()}`;
  }

  throw new Error(`Gemini Vision API Error: ${lastError}`);
}

module.exports = { analyzeRiceLeaf };