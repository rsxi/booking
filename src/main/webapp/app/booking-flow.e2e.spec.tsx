import React from 'react';
import { request } from 'node:http';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './app';

const base = process.env.BOOKING_URL;
const suite = base ? describe : describe.skip;
const salt = Math.floor(1000000 + Math.random() * 8000000);
const adminPhone = '+790' + salt + '1';
const clientPhone = '+790' + salt + '2';
const date = new Date();
date.setDate(date.getDate() + 2);
const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);

function sameOriginFetch(input: string, init?: RequestInit): Promise<Response> {
  // Use real HTTP against the running backend, keeping the frontend's relative API routes.
  return new Promise((resolve, reject) => {
    const req = request(
      new URL(input, base),
      { method: init?.method || 'GET', headers: init?.headers as Record<string, string> },
      response => {
        const chunks: Buffer[] = [];
        response.on('data', chunk => chunks.push(Buffer.from(chunk)));
        response.on('end', () =>
          resolve(
            new Response(response.statusCode === 204 ? null : Buffer.concat(chunks).toString('utf8'), {
              status: response.statusCode,
              headers: response.headers as Record<string, string>,
            }),
          ),
        );
      },
    );
    req.on('error', reject);
    req.end(init?.body);
  });
}
function navigateAsNewUser(path: string) {
  cleanup();
  sessionStorage.clear();
  window.history.replaceState({}, '', path);
  render(<App />);
}
function setField(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
function fillRegistration(phone: string, first: string, last: string) {
  setField('Имя', first);
  setField('Фамилия', last);
  setField('Номер телефона', phone);
  setField(/Код подтверждения/, '0000');
}
async function selectDateAndSlot() {
  setField('Дата', day);
  const slot = await screen.findByRole('button', { name: /10:00/ });
  await waitFor(() => expect((slot as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(slot);
}
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

suite('Booking SPA with real backend', () => {
  it('registers administrator, publishes calendar, books a client, cancels and verifies the webhook', async () => {
    vi.stubGlobal('fetch', sameOriginFetch);
    vi.stubGlobal(
      'confirm',
      vi.fn(() => true),
    );
    navigateAsNewUser('/');
    fireEvent.click(screen.getByRole('button', { name: 'Регистрация администратора' }));
    fillRegistration(adminPhone, 'Анна', 'Тест');
    setField(/Название бизнеса/, 'Студия тест');
    fireEvent.click(screen.getByRole('button', { name: 'Зарегистрироваться' }));
    await screen.findByRole('heading', { name: 'Настройка расписания' });
    fireEvent.click(await screen.findByRole('button', { name: 'Сб' }));
    fireEvent.click(screen.getByRole('button', { name: 'Вс' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить расписание' }));
    const link = await screen.findByLabelText('Ссылка на календарь');
    const path = new URL((link as HTMLInputElement).value).pathname;
    expect(path).toMatch(/^\/book\/[a-f0-9-]+$/);

    navigateAsNewUser(path);
    await screen.findByRole('heading', { name: 'Студия тест' });
    await selectDateAndSlot();
    fillRegistration(clientPhone, 'Пётр', 'Тест');
    fireEvent.click(screen.getByRole('button', { name: 'Зарегистрироваться' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Записаться' }));
    await screen.findByRole('heading', { name: 'Вы успешно записаны!' });
    fireEvent.click(screen.getByRole('button', { name: 'Мои записи' }));
    await screen.findByText('Студия тест');
    fireEvent.click(screen.getByRole('button', { name: 'Отменить' }));
    await screen.findByText('Отменена');

    navigateAsNewUser(path);
    await screen.findByRole('heading', { name: 'Студия тест' });
    await selectDateAndSlot(); // cancelled booking frees the slot

    navigateAsNewUser('/');
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }));
    setField('Номер телефона', adminPhone);
    setField(/Код подтверждения/, '0000');
    fireEvent.click(screen.getAllByRole('button', { name: 'Войти', exact: true }).at(-1)!);
    await screen.findByRole('heading', { name: 'Записи к вам' });
    await screen.findByText('Отменён');
    await screen.findByText('Webhook: доставлен', {}, { timeout: 15000 });
  }, 45000);

  it('enforces group capacity, shows bookings across businesses, and releases only the cancelled place', async () => {
    vi.stubGlobal('fetch', sameOriginFetch);
    vi.stubGlobal(
      'confirm',
      vi.fn(() => true),
    );

    async function createCalendar(phone: string, title: string, group: boolean) {
      navigateAsNewUser('/');
      fireEvent.click(screen.getByRole('button', { name: 'Регистрация администратора' }));
      fillRegistration(phone, 'Администратор', 'Тест');
      setField(/Название бизнеса/, title);
      fireEvent.click(screen.getByRole('button', { name: 'Зарегистрироваться' }));
      await screen.findByRole('heading', { name: 'Настройка расписания' });
      fireEvent.click(await screen.findByRole('button', { name: 'Сб' }));
      fireEvent.click(screen.getByRole('button', { name: 'Вс' }));
      if (group) {
        setField('Формат записи', 'GROUP');
        setField('Максимум участников', '2');
      }
      fireEvent.click(screen.getByRole('button', { name: 'Сохранить расписание' }));
      const url = await screen.findByLabelText('Ссылка на календарь');
      return new URL((url as HTMLInputElement).value).pathname;
    }

    async function bookViaUi(path: string, title: string, phone: string, existing: boolean) {
      navigateAsNewUser(path);
      await screen.findByRole('heading', { name: title });
      await selectDateAndSlot();
      if (existing) {
        fireEvent.click(screen.getByRole('button', { name: 'Уже зарегистрированы? Войти' }));
        setField('Номер телефона', phone);
        setField(/Код подтверждения/, '0000');
        fireEvent.click(screen.getByRole('button', { name: 'Войти', exact: true }));
      } else {
        fillRegistration(phone, 'Клиент', 'Тест');
        fireEvent.click(screen.getByRole('button', { name: 'Зарегистрироваться' }));
      }
      fireEvent.click(await screen.findByRole('button', { name: 'Записаться' }));
      await screen.findByRole('heading', { name: 'Вы успешно записаны!' });
    }

    const personalTitle = 'Индивидуальная студия';
    const groupTitle = 'Групповая студия';
    const personal = await createCalendar('+790' + salt + '3', personalTitle, false);
    const group = await createCalendar('+790' + salt + '4', groupTitle, true);
    const first = '+790' + salt + '5';
    const second = '+790' + salt + '6';
    const third = '+790' + salt + '7';
    expect(personal).not.toBe(group);
    await bookViaUi(personal, personalTitle, first, false);
    await bookViaUi(group, groupTitle, first, true);
    await bookViaUi(group, groupTitle, second, false);

    navigateAsNewUser(group);
    await screen.findByRole('heading', { name: groupTitle });
    setField('Дата', day);
    const occupied = await screen.findByRole('button', { name: /10:00.*Занято/ });
    expect((occupied as HTMLButtonElement).disabled).toBe(true);

    navigateAsNewUser('/');
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }));
    setField('Номер телефона', first);
    setField(/Код подтверждения/, '0000');
    fireEvent.click(screen.getAllByRole('button', { name: 'Войти', exact: true }).at(-1)!);
    const personalRow = (await screen.findByText(personalTitle)).closest('.listItem') as HTMLElement;
    const groupRow = (await screen.findByText(groupTitle)).closest('.listItem') as HTMLElement;
    expect(within(personalRow).getByRole('button', { name: 'Отменить' })).toBeTruthy();
    fireEvent.click(within(groupRow).getByRole('button', { name: 'Отменить' }));
    await screen.findByText('Отменена');
    expect(within(personalRow).getByRole('button', { name: 'Отменить' })).toBeTruthy();

    navigateAsNewUser(group);
    await screen.findByRole('heading', { name: groupTitle });
    setField('Дата', day);
    const freed = await screen.findByRole('button', { name: /10:00.*1 мест/ });
    expect((freed as HTMLButtonElement).disabled).toBe(false);
    await bookViaUi(group, groupTitle, third, false);
  }, 45000);
});
