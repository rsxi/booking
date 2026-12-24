import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, AuthForm } from './app';

const unknown = () => new Response(JSON.stringify({ detail: '404 NOT_FOUND "Номер ещё не зарегистрирован."' }), { status: 404 });

function enterLogin() {
  fireEvent.change(screen.getByLabelText('Номер телефона'), { target: { value: '+79001234567' } });
  fireEvent.change(screen.getByLabelText(/Код подтверждения/), { target: { value: '0000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Войти', exact: true }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Phone login and registration', () => {
  it('makes administrator registration explicit on the landing page', () => {
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Регистрация администратора' }));
    expect(screen.getByLabelText('Имя')).toBeTruthy();
    expect(screen.getByLabelText('Фамилия')).toBeTruthy();
    expect(screen.getByLabelText('Номер телефона')).toBeTruthy();
    expect(screen.getByLabelText(/Название бизнеса/)).toBeTruthy();
    expect(screen.getByLabelText(/Код подтверждения/)).toBeTruthy();
  });

  it('offers administrator registration for an unknown phone and retains phone and code', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(unknown())
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            token: 'demo-token',
            person: { id: '1', phone: '+79001234567', firstName: 'Анна', lastName: 'Иванова', administrator: true },
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);
    const success = vi.fn();
    render(<AuthForm mode="login" onSuccess={success} />);
    enterLogin();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('ещё не зарегистрирован');
    expect(alert.textContent).not.toContain('404');
    fireEvent.click(screen.getByRole('button', { name: 'Регистрация администратора' }));
    expect((screen.getByLabelText('Номер телефона') as HTMLInputElement).value).toBe('+79001234567');
    expect((screen.getByLabelText(/Код подтверждения/) as HTMLInputElement).value).toBe('0000');
    fireEvent.change(screen.getByLabelText('Имя'), { target: { value: 'Анна' } });
    fireEvent.change(screen.getByLabelText('Фамилия'), { target: { value: 'Иванова' } });
    fireEvent.click(screen.getByRole('button', { name: 'Зарегистрироваться' }));
    await waitFor(() => expect(success).toHaveBeenCalledOnce());
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({
      phone: '+79001234567',
      code: '0000',
      firstName: 'Анна',
      lastName: 'Иванова',
      administrator: true,
    });
  });

  it('offers client data only inside a public booking flow, preserving the phone', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(unknown()));
    render(<AuthForm mode="login" clientOnly onSuccess={vi.fn()} />);
    enterLogin();
    await screen.findByLabelText('Имя');
    expect((screen.getByLabelText('Номер телефона') as HTMLInputElement).value).toBe('+79001234567');
    expect(screen.queryByRole('button', { name: 'Регистрация администратора' })).toBeNull();
  });

  it('shows a readable wrong-code error instead of a Java status string', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response(JSON.stringify({ detail: '401 UNAUTHORIZED "Неверный код подтверждения"' }), { status: 401 })),
    );
    render(<AuthForm mode="login" onSuccess={vi.fn()} />);
    enterLogin();
    expect((await screen.findByRole('alert')).textContent).toBe('Неверный код подтверждения');
  });
});
