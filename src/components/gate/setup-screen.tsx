import { GateFrame } from './gate-frame';

/** The server refuses to work until it is configured safely. This page names variables, never values. */
export function SetupScreen({ problem }: { problem?: string }) {
  return (
    <GateFrame>
      <div className="space-y-3 text-body">
        <h2 className="text-lg font-semibold">{problem ? 'Pengaturan server salah' : 'Aplikasi terkunci'}</h2>
        {problem ? (
          <p className="rounded-xl border border-line bg-surface p-4 font-mono text-sm wrap-anywhere">{problem}</p>
        ) : (
          <p className="text-muted">
            API key sudah terpasang, tetapi kode aksesnya belum. Tanpa kode akses, siapa pun yang menemukan alamat ini bisa
            memakai saldo API Anda.
          </p>
        )}
        <ol className="list-decimal space-y-2 pl-5 text-muted">
          {problem ? (
            <li>Perbaiki nilai itu di .env.local, atau di pengaturan environment hosting Anda.</li>
          ) : (
            <li>
              Isi <code className="font-mono text-sm text-text">APP_PASSCODE</code> dan{' '}
              <code className="font-mono text-sm text-text">SESSION_SECRET</code>. Di komputer sendiri,{' '}
              <code className="font-mono text-sm text-text">npm run setup</code> mengisinya untuk Anda.
            </li>
          )}
          <li>Jalankan ulang server, lalu muat ulang halaman ini.</li>
        </ol>
      </div>
    </GateFrame>
  );
}
