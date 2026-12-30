import { NavLink } from 'react-router-dom';

export default function PengaturanSubNav() {
  const navItems = [
    { to: '/pengaturan/master', label: 'Master Data' },
    { to: '/pengaturan/pengguna', label: 'Pengguna & Penugasan Unit' },
    { to: '/pengaturan/periode', label: 'Periode & Pengajuan' },
    { to: '/pengaturan/audit', label: 'Jejak Audit' },
  ];

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        marginBottom: '16px',
        borderBottom: '1px solid #DFE5E1',
        paddingBottom: '12px',
        flexWrap: 'wrap',
      }}
    >
      <span style={{ fontSize: '12px', fontWeight: 600, color: '#4B5C55', marginRight: '4px' }}>
        Menu Pengaturan:
      </span>
      {navItems.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          className={({ isActive }) => `chip ${isActive ? 'ok' : 'nt'}`}
          style={({ isActive }) => ({
            padding: '6px 14px',
            textDecoration: 'none',
            fontSize: '13px',
            fontWeight: isActive ? 600 : 500,
            borderRadius: '99px',
            cursor: 'pointer',
            border: isActive ? '1px solid #006A4E' : '1px solid transparent',
            transition: 'all 0.15s ease',
          })}
        >
          {item.label}
        </NavLink>
      ))}
    </div>
  );
}
