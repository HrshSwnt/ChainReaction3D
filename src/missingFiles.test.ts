import { describe, expect, it, vi } from 'vitest';
import page from '../index.html?raw';

const SITE = 'https://example.com/game/';
const OLD_FILE = `${SITE}assets/index-old.js`;

/** Runs the script in the page, in a pretend browser whose storage outlives reloading. */
function openPage(stored = new Map<string, string>(), { online = true, readyState = 'loading' } = {}) {
  const body = { innerHTML: '' };
  const reload = vi.fn();
  const fetchPage = vi.fn(async () => {
    if (!online) throw new TypeError('Failed to fetch');
    return { ok: true };
  });
  let onError = (_event: { target: object }) => {};
  const script = /<script>([^]*?)<\/script>/.exec(page)![1];
  new Function('document', 'location', 'sessionStorage', 'fetch', 'addEventListener', script)(
    { body, baseURI: SITE, readyState },
    { pathname: '/game/', search: '', reload },
    {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    },
    fetchPage,
    (_type: string, listener: typeof onError) => (onError = listener),
  );
  const fail = async (target: object) => {
    onError({ target });
    await new Promise((resolve) => setTimeout(resolve));
  };
  return { body, reload, fetchPage, fail, stored };
}

describe('a page whose files were replaced by an update', () => {
  it('gets the new page, past the stored copy', async () => {
    const { fail, fetchPage, reload, body } = openPage();
    await fail({ src: OLD_FILE });
    await fail({ href: `${SITE}assets/index-old.css` });
    expect(fetchPage.mock.calls).toEqual([['/game/', { cache: 'reload' }]]);
    expect(reload).toHaveBeenCalledOnce();
    expect(body.innerHTML).toBe('');
  });

  it('says so instead of reloading forever', async () => {
    const first = openPage();
    await first.fail({ src: OLD_FILE });
    const second = openPage(first.stored);
    await second.fail({ src: OLD_FILE });
    expect(second.reload).not.toHaveBeenCalled();
    expect(second.body.innerHTML).toContain('could not load');
  });

  it('says so without a connection, and can be tried again', async () => {
    const { fail, reload, body, stored } = openPage(undefined, { online: false });
    await fail({ src: OLD_FILE });
    expect(reload).not.toHaveBeenCalled();
    expect(body.innerHTML).toContain('Try again');
    expect(stored.size).toBe(0);
  });

  it('leaves other errors alone', async () => {
    const page = openPage();
    await page.fail({ src: 'https://elsewhere.com/assets/a.js' });
    await page.fail({});
    const playing = openPage(undefined, { readyState: 'complete' });
    await playing.fail({ href: OLD_FILE });
    for (const { fetchPage, body } of [page, playing]) {
      expect(fetchPage).not.toHaveBeenCalled();
      expect(body.innerHTML).toBe('');
    }
  });
});
