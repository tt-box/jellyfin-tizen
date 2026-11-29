import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadAdapter, TIZEN_10 } from '../helpers/adapter.ts';

test('only http and https links are opened in the browser', () => {
    const context = loadAdapter(TIZEN_10);
    for (const url of ['file:///etc/passwd', 'tizen://settings', 'data:text/html,x', 'javascript:alert(1)', 'relative/page', 'http://[', '']) {
        context.NativeShell.openUrl(url);
    }
    context.NativeShell.openUrl('https://www.imdb.com/title/tt4154756/');
    context.NativeShell.openUrl('HTTP://Example.com/a');
    assert.deepEqual(context.calls.appControls, ['https://www.imdb.com/title/tt4154756/', 'http://example.com/a']);
});

test('a failing browser launch does not throw', () => {
    assert.doesNotThrow(() => loadAdapter(TIZEN_10, { launchThrows: true }).NativeShell.openUrl('https://jellyfin.org/'));
});

test('a click on an external web link opens the browser instead of the app window', () => {
    const context = loadAdapter(TIZEN_10);
    const click = (href: string, defaultPrevented = false): { prevented?: boolean } => {
        const event: { target: unknown; defaultPrevented: boolean; prevented?: boolean; preventDefault(): void } = {
            target: new context.Anchor(href),
            defaultPrevented,
            preventDefault() { this.prevented = true; }
        };
        context.fireWindow('click', event);
        return event;
    };

    assert.ok(click('https://www.themoviedb.org/movie/299536').prevented);
    assert.ok(!click('file:///opt/usr/apps/www/index.html#/home').prevented); // the app itself
    assert.ok(!click('https://handled.example/', true).prevented); // handled by jellyfin-web
    context.fireWindow('click', { target: null, defaultPrevented: false });
    assert.deepEqual(context.calls.appControls, ['https://www.themoviedb.org/movie/299536']);
});
