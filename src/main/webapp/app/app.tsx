import React, { FormEvent, useEffect, useState } from 'react';
import './booking.css';

type Person = { id: string; phone: string; firstName: string; lastName: string; businessName?: string; administrator: boolean };
type Session = { token: string; person: Person };
type Schedule = { id?: string; weekdays: number[]; opensAt: string; closesAt: string; mode: 'INDIVIDUAL' | 'GROUP'; capacity: number };
type PublicCalendar = Schedule & { id: string; title: string; timezone: string };
type Slot = { startsAt: string; time: string; available: number };
type Appointment = {
  id: string;
  calendarId: string;
  business: string;
  startsAt: string;
  status: 'ACTIVE' | 'CANCELLED';
  clientName: string;
  clientPhone: string;
};
type Webhook = { id: string; appointmentId: string; attempts: number; deliveredAt?: string; lastError?: string };
type Mode = 'login' | 'admin' | 'client';

const API = '/api/booking';
const KEY = 'booking-session-v1';
const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const defaultSchedule: Schedule = { weekdays: [1, 2, 3, 4, 5], opensAt: '09:00', closesAt: '18:00', mode: 'INDIVIDUAL', capacity: 1 };
const readSession = (): Session | null => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || 'null') as Session | null;
  } catch {
    return null;
  }
};
const describe = (e: unknown) => (e instanceof Error ? e.message : 'Не удалось выполнить действие');
const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const displayTime = (value: string) =>
  new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
const shortTime = (v: string) => v.slice(0, 5);

class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function api<T>(path: string, token?: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(API + path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...init.headers },
  });
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    const detail = problem.detail || problem.message || problem.title;
    // Spring's problem detail may include a technical status prefix. Show the actual reason instead.
    const reason = typeof detail === 'string' ? detail.replace(/^\d{3}\s+[A-Z_]+\s+"(.*)"$/, '$1') : '';
    throw new ApiError(
      response.status,
      reason || (response.status === 401 ? 'Проверьте код подтверждения или войдите снова' : 'Не удалось выполнить действие'),
    );
  }
  if (response.status === 204) return null as T;
  return response.json();
}
function Notice({ error }: { error: string }) {
  return error ? (
    <div role="alert" className="notice error">
      {error}
    </div>
  ) : null;
}
function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {subtitle && <p className="muted">{subtitle}</p>}
      {children}
    </section>
  );
}

export function AuthForm({
  mode,
  onSuccess,
  onClose,
  clientOnly = false,
}: {
  mode: Mode;
  onSuccess: (s: Session) => void;
  onClose?: () => void;
  clientOnly?: boolean;
}) {
  const [formMode, setFormMode] = useState<Mode>(mode);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [business, setBusiness] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  function switchMode(next: Mode) {
    setFormMode(next);
    setError('');
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const s = await api<Session>('/auth', undefined, {
        method: 'POST',
        body: JSON.stringify({
          phone,
          code,
          firstName: formMode === 'login' ? undefined : first,
          lastName: formMode === 'login' ? undefined : last,
          businessName: formMode === 'admin' ? business : undefined,
          administrator: formMode === 'admin',
        }),
      });
      onSuccess(s);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404 && formMode === 'login') {
        if (clientOnly) {
          setFormMode('client');
          setError('Этот номер ещё не зарегистрирован. Укажите имя и фамилию, чтобы продолжить.');
        } else {
          setError('Этот номер ещё не зарегистрирован. Администратор может зарегистрироваться ниже; клиенту нужна ссылка на календарь.');
        }
      } else {
        setError(describe(err));
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="stack">
      {formMode !== 'login' && (
        <>
          <strong>{formMode === 'admin' ? 'Регистрация администратора' : 'Данные клиента'}</strong>
          <div className="grid2">
            <label>
              Имя
              <input
                autoComplete="given-name"
                value={first}
                onChange={e => setFirst(e.target.value)}
                required
                maxLength={80}
                placeholder="Анна"
              />
            </label>
            <label>
              Фамилия
              <input
                autoComplete="family-name"
                value={last}
                onChange={e => setLast(e.target.value)}
                required
                maxLength={80}
                placeholder="Иванова"
              />
            </label>
          </div>
        </>
      )}
      {formMode === 'admin' && (
        <label>
          Название бизнеса <small>необязательно</small>
          <input value={business} onChange={e => setBusiness(e.target.value)} maxLength={120} placeholder="Студия, салон, консультации" />
        </label>
      )}
      <label>
        Номер телефона
        <input
          autoComplete="tel"
          type="tel"
          value={phone}
          onChange={e => setPhone(e.target.value)}
          required
          placeholder="+7 900 000-00-00"
        />
      </label>
      <label>
        Код подтверждения
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          onChange={e => setCode(e.target.value)}
          required
          minLength={4}
          maxLength={4}
          placeholder="0000"
        />
        <small>Демонстрационный код: 0000. SMS не отправляется.</small>
      </label>
      <Notice error={error} />
      <div className="actions">
        <button type="submit" disabled={busy}>
          {busy ? 'Подождите…' : formMode === 'login' ? 'Войти' : 'Зарегистрироваться'}
        </button>
        {onClose && (
          <button className="secondary" type="button" onClick={onClose}>
            Назад
          </button>
        )}
      </div>
      {formMode === 'login' ? (
        <div>
          <p className="muted small">Впервые здесь?</p>
          <div className="actions">
            {clientOnly ? (
              <button className="secondary" type="button" disabled={busy} onClick={() => switchMode('client')}>
                Указать данные клиента
              </button>
            ) : (
              <button className="secondary" type="button" disabled={busy} onClick={() => switchMode('admin')}>
                Регистрация администратора
              </button>
            )}
          </div>
        </div>
      ) : (
        <button className="linkButton" type="button" disabled={busy} onClick={() => switchMode('login')}>
          Уже зарегистрированы? Войти
        </button>
      )}
    </form>
  );
}

function CalendarPanel({ session }: { session: Session }) {
  const [schedule, setSchedule] = useState<Schedule>(defaultSchedule);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [hooks, setHooks] = useState<Webhook[]>([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const token = session.token;
  useEffect(() => {
    setLoading(true);
    api<Schedule | null>('/calendar', token)
      .then(value => {
        if (value) setSchedule({ ...value, opensAt: shortTime(value.opensAt), closesAt: shortTime(value.closesAt) });
      })
      .catch(e => setError(describe(e)))
      .finally(() => setLoading(false));
    const refresh = () =>
      Promise.all([api<Appointment[]>('/calendar/appointments', token), api<Webhook[]>('/calendar/webhooks', token)])
        .then(([a, w]) => {
          setAppointments(a);
          setHooks(w);
        })
        .catch(e => setError(describe(e)));
    void refresh();
    const timer = window.setInterval(refresh, 5000);
    return () => window.clearInterval(timer);
  }, [token]);
  const link = schedule.id ? window.location.origin + '/book/' + schedule.id : '';
  function dayToggle(day: number) {
    setSchedule(s => ({ ...s, weekdays: s.weekdays.includes(day) ? s.weekdays.filter(d => d !== day) : [...s.weekdays, day].sort() }));
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      const s = await api<Schedule>('/calendar', token, { method: 'PUT', body: JSON.stringify(schedule) });
      setSchedule({ ...s, opensAt: shortTime(s.opensAt), closesAt: shortTime(s.closesAt) });
      setSuccess('Расписание сохранено. Ссылка готова.');
    } catch (err) {
      setError(describe(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Section title="Настройка расписания" subtitle="Рабочие дни, время и формат. Каждая запись длится 60 минут.">
        {loading ? (
          <p>Загрузка…</p>
        ) : (
          <form onSubmit={save} className="stack">
            <div>
              <label>Рабочие дни</label>
              <div className="days">
                {weekdays.map((d, i) => (
                  <button
                    key={d}
                    className={'day ' + (schedule.weekdays.includes(i + 1) ? 'selected' : '')}
                    type="button"
                    aria-pressed={schedule.weekdays.includes(i + 1)}
                    onClick={() => dayToggle(i + 1)}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid2">
              <label>
                Начало работы
                <input
                  type="time"
                  value={schedule.opensAt}
                  onChange={e => setSchedule(s => ({ ...s, opensAt: e.target.value }))}
                  required
                />
              </label>
              <label>
                Конец работы
                <input
                  type="time"
                  value={schedule.closesAt}
                  onChange={e => setSchedule(s => ({ ...s, closesAt: e.target.value }))}
                  required
                />
              </label>
            </div>
            <label>
              Формат записи
              <select
                value={schedule.mode}
                onChange={e =>
                  setSchedule(s => ({
                    ...s,
                    mode: e.target.value as Schedule['mode'],
                    capacity: e.target.value === 'INDIVIDUAL' ? 1 : Math.max(2, s.capacity),
                  }))
                }
              >
                <option value="INDIVIDUAL">Индивидуальный</option>
                <option value="GROUP">Групповой</option>
              </select>
            </label>
            {schedule.mode === 'GROUP' && (
              <label>
                Максимум участников
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={schedule.capacity}
                  onChange={e => setSchedule(s => ({ ...s, capacity: Number(e.target.value) }))}
                  required
                />
              </label>
            )}
            <p className="muted small">Часовой пояс: Москва (UTC+3).</p>
            <Notice error={error} />
            {success && (
              <div className="notice success" role="status">
                {success}
              </div>
            )}
            <button disabled={busy || !schedule.weekdays.length}>{busy ? 'Сохранение…' : 'Сохранить расписание'}</button>
          </form>
        )}
      </Section>
      {link && (
        <Section title="Ваша ссылка для клиентов" subtitle="Отправьте её клиентам, чтобы они могли самостоятельно записываться.">
          <div className="copy">
            <input aria-label="Ссылка на календарь" readOnly value={link} onFocus={e => e.target.select()} />
            <button
              className="secondary"
              onClick={() => {
                navigator.clipboard
                  ?.writeText(link)
                  .then(() => setSuccess('Ссылка скопирована.'))
                  .catch(() => setSuccess('Скопируйте ссылку из поля.'));
              }}
            >
              Копировать
            </button>
          </div>
          <a className="textLink" href={'/book/' + schedule.id} target="_blank" rel="noreferrer">
            Открыть публичный календарь ↗
          </a>
        </Section>
      )}
      <Section title="Записи к вам" subtitle="Обновляются автоматически. Статус webhook виден после доставки.">
        {!appointments.length ? (
          <p className="empty">Пока нет записей.</p>
        ) : (
          <div className="list">
            {appointments.map(a => {
              const hook = hooks.find(h => h.appointmentId === a.id);
              return (
                <div className="listItem" key={a.id}>
                  <div>
                    <strong>{displayTime(a.startsAt)}</strong>
                    <p>
                      {a.clientName} · {a.clientPhone}
                    </p>
                    <small>
                      Webhook: {hook?.deliveredAt ? 'доставлен' : hook?.lastError ? 'повтор: ' + hook.lastError : 'ожидает доставки'}
                    </small>
                  </div>
                  <span className={'badge ' + (a.status === 'CANCELLED' ? 'cancelled' : '')}>
                    {a.status === 'ACTIVE' ? 'Записан' : 'Отменён'}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </Section>
    </>
  );
}

function ClientPanel({ session }: { session: Session }) {
  const [items, setItems] = useState<Appointment[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  function load() {
    return api<Appointment[]>('/appointments', session.token)
      .then(setItems)
      .catch(e => setError(describe(e)))
      .finally(() => setLoading(false));
  }
  useEffect(() => {
    void load();
  }, [session.token]);
  async function cancel(item: Appointment) {
    if (!window.confirm('Отменить запись на ' + displayTime(item.startsAt) + '?')) return;
    setError('');
    setBusy(item.id);
    try {
      await api<void>('/appointments/' + item.id, session.token, { method: 'DELETE' });
      await load();
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy('');
    }
  }
  return (
    <Section title="Мои записи" subtitle="Все ваши бронирования у разных администраторов.">
      <Notice error={error} />
      {loading ? (
        <p>Загрузка…</p>
      ) : !items.length ? (
        <p className="empty">У вас пока нет записей. Перейдите по ссылке вашего специалиста.</p>
      ) : (
        <div className="list">
          {items.map(a => (
            <div key={a.id} className="listItem">
              <div>
                <strong>{a.business}</strong>
                <p>{displayTime(a.startsAt)} · 60 минут</p>
                <a href={'/book/' + a.calendarId}>Календарь бизнеса</a>
              </div>
              {a.status === 'ACTIVE' ? (
                <button className="secondary danger smallButton" disabled={busy === a.id} onClick={() => void cancel(a)}>
                  Отменить
                </button>
              ) : (
                <span className="badge cancelled">Отменена</span>
              )}
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

function PublicBooking({ id, session, onSession }: { id: string; session: Session | null; onSession: (s: Session) => void }) {
  const [calendar, setCalendar] = useState<PublicCalendar | null>(null);
  const [date, setDate] = useState(today());
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [error, setError] = useState('');
  const [slotsLoading, setSlotsLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Appointment | null>(null);
  function loadSlots() {
    setSlotsLoading(true);
    return api<Slot[]>('/public/' + id + '/slots?date=' + encodeURIComponent(date))
      .then(setSlots)
      .catch(e => setError(describe(e)))
      .finally(() => setSlotsLoading(false));
  }
  useEffect(() => {
    api<PublicCalendar>('/public/' + id)
      .then(setCalendar)
      .catch(e => setError(describe(e)));
  }, [id]);
  useEffect(() => {
    setSlot(null);
    void loadSlots();
  }, [id, date]);
  async function book() {
    if (!slot || !session) return;
    setError('');
    setBusy(true);
    try {
      const a = await api<Appointment>('/appointments', session.token, {
        method: 'POST',
        body: JSON.stringify({ calendarId: id, startsAt: slot.startsAt }),
      });
      setDone(a);
      setSlot(null);
      await loadSlots();
    } catch (e) {
      setError(describe(e));
      await loadSlots();
    } finally {
      setBusy(false);
    }
  }
  if (!calendar)
    return (
      <Section title="Онлайн-запись">
        <Notice error={error} />
        {!error && <p>Загрузка календаря…</p>}
      </Section>
    );
  return (
    <>
      <div className="publicTitle">
        <span className="eyebrow">ОНЛАЙН-ЗАПИСЬ</span>
        <h1>{calendar.title}</h1>
        <p>Выберите удобное время. Продолжительность: 60 минут.</p>
      </div>
      {done && (
        <Section title="Вы успешно записаны!">
          <div className="notice success" role="status">
            {done.business} · {displayTime(done.startsAt)}
          </div>
          <div className="actions">
            <a className="button" href="/my">
              Мои записи
            </a>
            <button className="secondary" onClick={() => setDone(null)}>
              Новая запись
            </button>
          </div>
        </Section>
      )}
      {!done && (
        <>
          <Section
            title="1. Выберите дату и время"
            subtitle={
              calendar.mode === 'GROUP'
                ? 'Групповая запись. Доступность мест указана на каждом времени.'
                : 'Индивидуальная запись. Часовой пояс: Москва.'
            }
          >
            <label>
              Дата
              <input type="date" min={today()} value={date} onChange={e => setDate(e.target.value)} required />
            </label>
            {slotsLoading ? (
              <p className="muted">Загрузка…</p>
            ) : slots.length === 0 ? (
              <p className="empty">В этот день нет доступных слотов. Выберите другую дату.</p>
            ) : (
              <div className="slots">
                {slots.map(s => (
                  <button
                    key={s.startsAt}
                    type="button"
                    className={'slot ' + (slot?.startsAt === s.startsAt ? 'selected' : '')}
                    disabled={!s.available}
                    aria-pressed={slot?.startsAt === s.startsAt}
                    onClick={() => {
                      setSlot(s);
                      setError('');
                    }}
                  >
                    <strong>{shortTime(s.time)}</strong>
                    <small>{s.available ? (calendar.mode === 'GROUP' ? s.available + ' мест' : 'Свободно') : 'Занято'}</small>
                  </button>
                ))}
              </div>
            )}
            <Notice error={error} />
          </Section>
          {slot && (
            <Section title="2. Подтвердите запись" subtitle={displayTime(slot.startsAt) + ' · 60 минут'}>
              {!session ? (
                <>
                  <p>Укажите имя и телефон, чтобы подтвердить запись.</p>
                  <AuthForm mode="client" onSuccess={onSession} clientOnly />
                </>
              ) : (
                <>
                  <div className="notice">
                    {session.person.firstName} {session.person.lastName} · {session.person.phone}
                  </div>
                  <button disabled={busy} onClick={() => void book()}>
                    {busy ? 'Запись…' : 'Записаться'}
                  </button>
                </>
              )}
            </Section>
          )}
        </>
      )}
    </>
  );
}

export function App() {
  const [session, setSession] = useState<Session | null>(readSession);
  const [mode, setMode] = useState<Mode | null>(null);
  const [route, setRoute] = useState(window.location.pathname);
  useEffect(() => {
    const handle = () => {
      setRoute(window.location.pathname);
      setMode(null);
    };
    window.addEventListener('popstate', handle);
    return () => window.removeEventListener('popstate', handle);
  }, []);
  useEffect(() => {
    if (!session) return;
    api<Person>('/me', session.token)
      .then(person => {
        if (JSON.stringify(person) !== JSON.stringify(session.person)) saveSession({ ...session, person });
      })
      .catch(() => {
        sessionStorage.removeItem(KEY);
        setSession(null);
      });
  }, [session?.token]);
  function navigate(path: string) {
    window.history.pushState({}, '', path);
    setRoute(path);
    setMode(null);
  }
  function saveSession(s: Session) {
    sessionStorage.setItem(KEY, JSON.stringify(s));
    setSession(s);
  }
  function accept(s: Session) {
    saveSession(s);
    setMode(null);
    navigate(s.person.administrator ? '/admin' : '/my');
  }
  function logout() {
    sessionStorage.removeItem(KEY);
    setSession(null);
    setMode(null);
    if (!route.startsWith('/book/')) navigate('/');
  }
  const publicId = /^\/book\/([0-9a-f-]{36})\/?$/i.exec(route)?.[1];
  return (
    <div className="bookingApp">
      <header className="topbar">
        <div className="nav">
          <a
            href="/"
            className="brand"
            onClick={e => {
              e.preventDefault();
              navigate('/');
            }}
          >
            <span className="brandMark">✓</span> Запись<span className="muted">.онлайн</span>
          </a>
          <div className="navLinks">
            {session && (
              <>
                <button className="navButton" onClick={() => navigate('/my')}>
                  Мои записи
                </button>
                {session.person.administrator && (
                  <button className="navButton" onClick={() => navigate('/admin')}>
                    Расписание
                  </button>
                )}
                <button className="navButton" onClick={logout}>
                  Выйти
                </button>
              </>
            )}
            {!session && !publicId && (
              <button
                className="secondary smallButton"
                onClick={() => {
                  navigate('/');
                  setMode('login');
                }}
              >
                Войти
              </button>
            )}
          </div>
        </div>
      </header>
      <main className="layout">
        {publicId ? (
          <PublicBooking key={publicId} id={publicId} session={session} onSession={saveSession} />
        ) : session && route === '/admin' && session.person.administrator ? (
          <>
            <div className="publicTitle">
              <span className="eyebrow">КАБИНЕТ БИЗНЕСА</span>
              <h1>{session.person.businessName || session.person.firstName}</h1>
            </div>
            <CalendarPanel key={session.person.id} session={session} />
          </>
        ) : session && route === '/my' ? (
          <>
            <div className="publicTitle">
              <span className="eyebrow">ЛИЧНЫЙ КАБИНЕТ</span>
              <h1>Здравствуйте, {session.person.firstName}!</h1>
            </div>
            <ClientPanel key={session.person.id} session={session} />
          </>
        ) : mode ? (
          <Section title="Вход и регистрация" subtitle="Всего несколько полей — без паролей.">
            <AuthForm key={mode} mode={mode} onSuccess={accept} onClose={() => setMode(null)} />
          </Section>
        ) : (
          <section className="hero">
            <span className="eyebrow">ПРОСТАЯ ОНЛАЙН-ЗАПИСЬ</span>
            <h1>
              Меньше переписки.
              <br />
              Больше записей.
            </h1>
            <p>Создайте расписание за минуту, поделитесь ссылкой и получайте записи клиентов. Без сложных настроек.</p>
            <div className="actions">
              <button onClick={() => (session?.person.administrator ? navigate('/admin') : setMode('admin'))}>
                {session?.person.administrator ? 'Моё расписание' : 'Регистрация администратора'}
              </button>
              <button className="secondary" onClick={() => (session ? navigate('/my') : setMode('login'))}>
                Мои записи
              </button>
            </div>
            <div className="steps">
              <div>
                <span>01</span>
                <strong>Регистрация</strong>
                <p>Имя и телефон.</p>
              </div>
              <div>
                <span>02</span>
                <strong>Расписание</strong>
                <p>Дни, часы, формат.</p>
              </div>
              <div>
                <span>03</span>
                <strong>Своя ссылка</strong>
                <p>Клиенты записываются сами.</p>
              </div>
            </div>
          </section>
        )}
      </main>
      <footer>Запись.онлайн · Демонстрационный прототип · Часовой пояс Europe/Moscow</footer>
    </div>
  );
}
export default App;
