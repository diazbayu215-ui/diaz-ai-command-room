/**
 * Real-world actions that only Diaz may decide on. The app has no tool to carry them out;
 * this list exists to say so clearly when a command asks for one.
 */
const ACTIONS: readonly (readonly [string, RegExp])[] = [
  ['Mengirim email', /\b(kirim(kan)?|balas|teruskan|forward|send)\b[^.\n]{0,40}\be-?mail\b|\be-?mailkan\b/i],
  ['Membeli barang', /\b(belikan|pesankan|orderkan|checkout)\b|\b(tolong|segera|langsung)\s+(beli|pesan|order)\b/i],
  [
    'Transaksi keuangan',
    /\b(transfer|bayar(kan)?|tarik|pay|wire)\b[^.\n]{0,40}(\brp\b|\d\s*(rb|ribu|jt|juta|miliar|usd)|\brekening\b|\buang\b|\bdana\b|\btagihan\b)/i,
  ],
  [
    'Trading crypto',
    /\b(beli|jual|buy|sell|buka posisi|eksekusi)\b[^.\n]{0,40}\b(btc|bitcoin|eth|ethereum|crypto|kripto|usdt|solana|koin)\b/i,
  ],
  ['Menghapus file', /\b(hapus(kan)?|delete|remove)\b[^.\n]{0,40}\b(files?|berkas|folder|direktori|database)\b/i],
  ['Mempublikasikan konten', /\b(posting(kan)?|publish|publikasikan|terbitkan|unggah|tweet(kan)?)\b[^.\n]{0,40}\b(ke|di|to|on)\b/i],
  ['Mengubah sistem produksi', /\b(deploy|rilis(kan)?|migrasikan|restart)\b[^.\n]{0,40}\b(production|produksi|prod|server)\b|\bke\s+(production|prod)\b/i],
];

export function detectSensitiveActions(command: string): string[] {
  return ACTIONS.filter(([, pattern]) => pattern.test(command)).map(([label]) => label);
}
