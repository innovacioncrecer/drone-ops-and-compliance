'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React from 'react';
import toast from 'react-hot-toast';
import styles from './Admin.module.css';
import { Recording } from '@/lib/recordings';
import { RecordingGallery } from './RecordingGallery';
import { RefreshCw } from 'lucide-react';

type AdminUserRole = 'administrador' | 'operador' | 'observador';
type AdminUserStatus = 'activo' | 'inactivo';

type AdminUser = {
  id: string;
  name: string;
  email: string;
  role: AdminUserRole;
  status: AdminUserStatus;
  createdAt: string;
  updatedAt: string;
};

const emptyForm = {
  id: '',
  name: '',
  email: '',
  password: '',
  role: 'operador' as AdminUserRole,
  status: 'activo' as AdminUserStatus,
};

export default function AdminPage() {
  const router = useRouter();
  const [users, setUsers] = React.useState<AdminUser[]>([]);
  const [recordings, setRecordings] = React.useState<Recording[]>([]);
  const [activeTab, setActiveTab] = React.useState<'users' | 'recordings'>('users');
  const [userForm, setUserForm] = React.useState(emptyForm);
  const [roomFilter, setRoomFilter] = React.useState('');
  const [loadingUsers, setLoadingUsers] = React.useState(true);
  const [loadingRecordings, setLoadingRecordings] = React.useState(true);
  const [recordingNotice, setRecordingNotice] = React.useState('');
  const recordingRequest = React.useRef<AbortController | null>(null);
  const [savingUser, setSavingUser] = React.useState(false);

  const loadUsers = React.useCallback(async () => {
    setLoadingUsers(true);
    try {
      const response = await fetch('/api/admin/users', { cache: 'no-store' });
      if (!response.ok) throw new Error(await response.text());
      const data = (await response.json()) as { users: AdminUser[] };
      setUsers(data.users);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudieron cargar usuarios.');
    } finally {
      setLoadingUsers(false);
    }
  }, []);

  const loadRecordings = React.useCallback(async () => {
    recordingRequest.current?.abort();
    const controller = new AbortController();
    recordingRequest.current = controller;
    try {
      const url = new URL('/api/admin/recordings', window.location.origin);
      if (roomFilter.trim()) {
        url.searchParams.set('roomName', roomFilter.trim());
      }

      const response = await fetch(url.toString(), { cache: 'no-store', signal: controller.signal });
      if (!response.ok) throw new Error(await response.text());
      const data = (await response.json()) as { recordings: Recording[]; warnings?: string[] };
      if (controller.signal.aborted) return;
      setRecordings(data.recordings);
      setRecordingNotice(data.warnings?.join(' ') ?? '');
    } catch (error) {
      if (!controller.signal.aborted) setRecordingNotice(error instanceof Error ? error.message : 'No se pudieron cargar grabaciones.');
    } finally {
      if (!controller.signal.aborted) setLoadingRecordings(false);
    }
  }, [roomFilter]);

  React.useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  React.useEffect(() => {
    void loadRecordings();
    const refreshVisible = () => {
      if (document.visibilityState === 'visible' && !document.querySelector('dialog[open]')) void loadRecordings();
    };
    const timer = activeTab === 'recordings' ? window.setInterval(refreshVisible, 30000) : undefined;
    return () => {
      window.clearInterval(timer);
      recordingRequest.current?.abort();
    };
  }, [activeTab, loadRecordings]);

  const saveUser = React.useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      setSavingUser(true);

      try {
        const response = await fetch('/api/admin/users', {
          method: userForm.id ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(userForm),
        });

        if (!response.ok) throw new Error(await response.text());
        setUserForm(emptyForm);
        await loadUsers();
        toast.success(userForm.id ? 'Usuario actualizado.' : 'Usuario creado.');
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'No se pudo guardar el usuario.');
      } finally {
        setSavingUser(false);
      }
    },
    [loadUsers, userForm],
  );

  const editUser = React.useCallback((user: AdminUser) => {
    setUserForm({
      id: user.id,
      name: user.name,
      email: user.email,
      password: '',
      role: user.role,
      status: user.status,
    });
  }, []);

  const deleteUser = React.useCallback(
    async (user: AdminUser) => {
      const confirmed = window.confirm(`Eliminar usuario ${user.name}?`);
      if (!confirmed) return;

      try {
        const response = await fetch(`/api/admin/users?id=${encodeURIComponent(user.id)}`, {
          method: 'DELETE',
        });
        if (!response.ok) throw new Error(await response.text());
        await loadUsers();
        toast.success('Usuario eliminado.');
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'No se pudo eliminar el usuario.');
      }
    },
    [loadUsers],
  );

  const logout = React.useCallback(async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/');
    router.refresh();
  }, [router]);

  const activeUsers = users.filter((user) => user.status === 'activo').length;
  const activeRecordings = recordings.filter((recording) =>
    ['iniciando', 'activo', 'finalizando'].includes(recording.status.toLowerCase()),
  ).length;

  return (
    <main className={styles.admin} data-lk-theme="default">
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Administración</p>
          <h1>Centro de operaciones</h1>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <Link className="lk-button" href="/">
            Volver
          </Link>
          <button className="lk-button" onClick={logout} type="button">
            Cerrar sesión
          </button>
        </div>
      </header>

      <section className={styles.metrics} aria-label="Resumen">
        <div>
          <span>Usuarios</span>
          <strong>{users.length}</strong>
        </div>
        <div>
          <span>Activos</span>
          <strong>{activeUsers}</strong>
        </div>
        <div>
          <span>Grabaciones</span>
          <strong>{recordings.length}</strong>
        </div>
        <div>
          <span>En curso</span>
          <strong>{activeRecordings}</strong>
        </div>
      </section>

      <nav className={styles.tabs} aria-label="Secciones">
        <button
          className={activeTab === 'users' ? styles.activeTab : ''}
          onClick={() => setActiveTab('users')}
          type="button"
        >
          Usuarios
        </button>
        <button
          className={activeTab === 'recordings' ? styles.activeTab : ''}
          onClick={() => setActiveTab('recordings')}
          type="button"
        >
          Grabaciones
        </button>
      </nav>

      {activeTab === 'users' ? (
        <section className={styles.workspace}>
          <form className={styles.userForm} onSubmit={saveUser}>
            <h2>{userForm.id ? 'Editar usuario' : 'Nuevo usuario'}</h2>
            <label>
              Nombre
              <input
                required
                value={userForm.name}
                onChange={(event) => setUserForm({ ...userForm, name: event.target.value })}
              />
            </label>
            <label>
              Correo
              <input
                required
                type="email"
                value={userForm.email}
                onChange={(event) => setUserForm({ ...userForm, email: event.target.value })}
              />
            </label>
            <label>
              Contraseña{userForm.id ? ' (dejar vacío para no cambiar)' : ''}
              <input
                required={!userForm.id}
                type="password"
                autoComplete="new-password"
                minLength={8}
                placeholder={userForm.id ? 'Nueva contraseña (opcional)' : 'Mínimo 8 caracteres'}
                value={userForm.password}
                onChange={(event) => setUserForm({ ...userForm, password: event.target.value })}
              />
            </label>
            <label>
              Rol
              <select
                value={userForm.role}
                onChange={(event) =>
                  setUserForm({ ...userForm, role: event.target.value as AdminUserRole })
                }
              >
                <option value="administrador">Administrador</option>
                <option value="operador">Operador</option>
                <option value="observador">Observador</option>
              </select>
            </label>
            <label>
              Estado
              <select
                value={userForm.status}
                onChange={(event) =>
                  setUserForm({ ...userForm, status: event.target.value as AdminUserStatus })
                }
              >
                <option value="activo">Activo</option>
                <option value="inactivo">Inactivo</option>
              </select>
            </label>
            <div className={styles.formActions}>
              <button className="lk-button" disabled={savingUser} type="submit">
                {savingUser ? 'Guardando...' : userForm.id ? 'Actualizar' : 'Crear'}
              </button>
              {userForm.id ? (
                <button
                  className="lk-button"
                  onClick={() => setUserForm(emptyForm)}
                  type="button"
                >
                  Cancelar
                </button>
              ) : null}
            </div>
          </form>

          <div className={styles.tablePanel}>
            <div className={styles.tableHeader}>
              <h2>Usuarios</h2>
              <button className="lk-button" onClick={loadUsers} type="button">
                Actualizar
              </button>
            </div>
            <div className={styles.tableScroll}>
              <table>
                <thead>
                  <tr>
                    <th>Nombre</th>
                    <th>Correo</th>
                    <th>Rol</th>
                    <th>Estado</th>
                    <th>Actualizado</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingUsers ? (
                    <tr>
                      <td colSpan={6}>Cargando usuarios...</td>
                    </tr>
                  ) : users.length === 0 ? (
                    <tr>
                      <td colSpan={6}>Sin usuarios registrados.</td>
                    </tr>
                  ) : (
                    users.map((user) => (
                      <tr key={user.id}>
                        <td>{user.name}</td>
                        <td>{user.email}</td>
                        <td>{labelRole(user.role)}</td>
                        <td>
                          <span className={statusClass(user.status)}>{labelStatus(user.status)}</span>
                        </td>
                        <td>{formatDate(user.updatedAt)}</td>
                        <td>
                          <div className={styles.rowActions}>
                            <button className="lk-button" onClick={() => editUser(user)} type="button">
                              Editar
                            </button>
                            <button
                              className="lk-button"
                              onClick={() => deleteUser(user)}
                              type="button"
                            >
                              Eliminar
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : (
        <section className={styles.recordingsPanel}>
          <div className={styles.tableHeader}>
            <h2>Grabaciones</h2>
            <form className={styles.filterBar} onSubmit={(event) => event.preventDefault()}>
              <input
                placeholder="Sala"
                aria-label="Filtrar por sala"
                value={roomFilter}
                onChange={(event) => setRoomFilter(event.target.value)}
              />
              <button className="lk-button" onClick={loadRecordings} disabled={loadingRecordings}
                title="Actualizar grabaciones" aria-label="Actualizar grabaciones" type="button">
                <RefreshCw size={18} aria-hidden="true" />
              </button>
            </form>
          </div>
          {recordingNotice && <p role="status">{recordingNotice}</p>}
          <RecordingGallery incomplete={Boolean(recordingNotice)} recordings={recordings} loading={loadingRecordings} refresh={loadRecordings} />
        </section>
      )}
    </main>
  );
}

function labelRole(role: AdminUserRole): string {
  if (role === 'administrador') return 'Administrador';
  if (role === 'observador') return 'Observador';
  return 'Operador';
}

function labelStatus(status: AdminUserStatus): string {
  return status === 'activo' ? 'Activo' : 'Inactivo';
}

function formatDate(value: string | null): string {
  if (!value) return 'No disponible';
  return new Intl.DateTimeFormat('es-DO', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function statusClass(status: AdminUserStatus): string {
  return status === 'activo' ? styles.statusOk : styles.statusMuted;
}

