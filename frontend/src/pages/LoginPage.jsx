import { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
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
      const msg =
        serverMsg ||
        (err.response?.status === 500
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
        display: 'grid',
        placeItems: 'center',
        padding: '24px',
        backgroundImage: "linear-gradient(rgba(35, 43, 74, 0.45), rgba(35, 43, 74, 0.65)), url('/gedung-rssg.svg')",
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }}
    >
      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: '400px',
          padding: '32px',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
          borderRadius: '16px',
          boxSizing: 'border-box',
          backgroundColor: '#ffffff',
          boxShadow: '0 12px 36px rgba(0, 0, 0, 0.25)',
        }}
      >
        <div>
          <img
            src="/logo-rssg.webp"
            alt="RS Semen Gresik"
            style={{
              height: '48px',
              width: 'auto',
              objectFit: 'contain',
              margin: '0 auto 12px',
              display: 'block',
            }}
          />
          <h1 style={{ marginTop: '4px', textAlign: 'center' }}>Sistem RKAP</h1>
          <p style={{ margin: '6px 0 0', color: '#5E6070', textAlign: 'center' }}>
            Masuk untuk mengisi dan memonitor anggaran biaya dan investasi.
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

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <label htmlFor="em">
            Email
            <input
              id="em"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nama@ptcn.id"
              required
            />
          </label>

          <label htmlFor="pw">
            Kata sandi
            <input
              id="pw"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
            />
          </label>

          <button type="submit" className="btn" disabled={isSubmitting}>
            {isSubmitting ? 'Memproses...' : 'Masuk'}
          </button>
        </form>

        <p style={{ margin: 0, fontSize: '13px', color: '#5E6070', textAlign: 'center', minHeight: '42px' }}>
          Lupa kata sandi? Hubungi Akuntansi. <br />
          Akun CN dan CNH memakai satu pintu masuk yang sama.
        </p>
      </div>
    </div>
  );
}
