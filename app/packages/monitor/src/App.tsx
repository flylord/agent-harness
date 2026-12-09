import { NavLink, Route, Routes } from 'react-router-dom';
import { RunsPage } from './pages/RunsPage';
import { RunPage } from './pages/RunPage';
import { LanesPage } from './pages/LanesPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { SettingsPage } from './pages/SettingsPage';

const links = [
  { to: '/', label: 'Runovi', end: true },
  { to: '/lanes', label: 'Linije', end: false },
  { to: '/projects', label: 'Projekti', end: false },
  { to: '/settings', label: 'Podešavanja', end: false },
];

export function App() {
  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <nav className="flex gap-4 border-b border-gray-300 bg-white px-6 py-3">
        <span className="font-semibold">Agent harness</span>
        {links.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => (isActive ? 'font-semibold underline' : 'text-gray-600 hover:underline')}>
            {l.label}
          </NavLink>
        ))}
      </nav>
      <main className="p-6">
        <Routes>
          <Route path="/" element={<RunsPage />} />
          <Route path="/runs/:id" element={<RunPage />} />
          <Route path="/lanes" element={<LanesPage />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<p>Stranica ne postoji.</p>} />
        </Routes>
      </main>
    </div>
  );
}
