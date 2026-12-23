import { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { User, Lock } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const from = location.state?.from?.pathname || '/dashboard';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await login(email, password);
      navigate(from, { replace: true });
    } catch (err) {
      const serverMsg =
        typeof err.response?.data?.message === 'string'
          ? err.response.data.message
          : typeof err.response?.data === 'string'
            ? err.response.data
            : null;
      const status = err.response?.status;
      const msg =
        serverMsg ||
        (status === 502 || status === 503 || status === 504
          ? `Server backend tidak dapat dijangkau (HTTP ${status}). Pastikan server backend sedang berjalan atau muat ulang beberapa saat lagi.`
          : status === 500
            ? 'Terjadi kendala koneksi server backend atau database (HTTP 500). Periksa pengaturan lingkungan server.'
            : err.message || 'Login gagal. Periksa email dan kata sandi Anda.');
      setError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        boxSizing: 'border-box',
        backgroundImage:
          "linear-gradient(rgba(15, 23, 42, 0.5), rgba(15, 23, 42, 0.7)), url('/gedung-rssg.svg')",
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }}
    >
      <main
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          boxSizing: 'border-box',
        }}
      >
        <div
          className="card"
          style={{
            width: '100%',
            maxWidth: '420px',
            padding: '36px 32px 32px',
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
            borderRadius: '16px',
            border: 'none',
            boxSizing: 'border-box',
            backgroundColor: '#ffffff',
            boxShadow: '0 20px 50px rgba(0, 0, 0, 0.28)',
          }}
        >
          <div>
            <img
              src="/logo-rssg.webp"
              alt="RS Semen Gresik"
              style={{
                height: '80px',
                width: 'auto',
                objectFit: 'contain',
                margin: '0 auto 14px',
                display: 'block',
              }}
            />
            <h1
              style={{
                margin: 0,
                textAlign: 'center',
                fontSize: '24px',
                fontWeight: 700,
                color: '#1F2233',
              }}
            >
              Sistem RKAP · RSSG
            </h1>
            <p
              style={{
                margin: '6px 0 0',
                color: '#64748B',
                textAlign: 'center',
                fontSize: '11px',
                lineHeight: 1.45,
              }}
            >
              Digitalisasi Anggaran Monitoring Biaya & Capital Expenditure
            </p>
          </div>

          {error && (
            <div
              className="chip bd"
              style={{
                display: 'flex',
                width: '100%',
                boxSizing: 'border-box',
                justifyContent: 'center',
                padding: '8px 12px',
                borderRadius: '8px',
              }}
            >
              {error}
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
          >
            <label
              htmlFor="em"
              style={{ gap: '6px', fontSize: '11px', fontWeight: 500, color: '#334155' }}
            >
              <b>Email</b>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <User
                  size={18}
                  style={{
                    position: 'absolute',
                    left: '12px',
                    color: '#64748B',
                    pointerEvents: 'none',
                  }}
                />
                <input
                  id="em"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@ptcn.id"
                  required
                  style={{
                    width: '100%',
                    paddingLeft: '40px',
                    borderRadius: '8px',
                    backgroundColor: '#F0F5FF',
                    border: '1px solid #D5DCE6',
                    fontSize: '12px',
                  }}
                />
              </div>
            </label>

            <label
              htmlFor="pw"
              style={{ gap: '6px', fontSize: '11px', fontWeight: 500, color: '#334155' }}
            >
              <b>Password</b>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <Lock
                  size={18}
                  style={{
                    position: 'absolute',
                    left: '12px',
                    color: '#64748B',
                    pointerEvents: 'none',
                  }}
                />
                <input
                  id="pw"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  style={{
                    width: '100%',
                    paddingLeft: '40px',
                    borderRadius: '8px',
                    backgroundColor: '#F0F5FF',
                    border: '1px solid #D5DCE6',
                    fontSize: '12px',
                  }}
                />
              </div>
            </label>

            <button
              type="submit"
              className="btn"
              disabled={isSubmitting}
              style={{
                width: '100%',
                borderRadius: '8px',
                fontWeight: 600,
                fontSize: '14px',
                marginTop: '4px',
              }}
            >
              {isSubmitting ? 'Memproses...' : 'Masuk'}
            </button>
          </form>

          <p
            style={{
              margin: 0,
              fontSize: '12px',
              color: '#5E6070',
              textAlign: 'center',
              minHeight: '10px',
            }}
          >
            Lupa kata sandi? Hubungi Akuntansi.
          </p>
        </div>

        <p
          style={{
            margin: '20px 0 0',
            fontSize: '12px',
            color: 'rgba(255, 255, 255, 0.92)',
            textAlign: 'center',
            textShadow: '0 1px 3px rgba(0, 0, 0, 0.55)',
            fontWeight: 500,
          }}
        >
          Akun CN dan CNH memakai satu pintu masuk yang sama.
        </p>
      </main>

      <footer
        style={{
          width: '100%',
          textAlign: 'center',
          fontSize: '12px',
          color: 'rgba(255, 255, 255, 0.85)',
          marginBottom: '12px',
        }}
      >
        © {new Date().getFullYear()} RS Semen Gresik · PT Cipta Nirmala &amp; PT Cipta Nirmala
        Husada
      </footer>
    </div>
  );
}
