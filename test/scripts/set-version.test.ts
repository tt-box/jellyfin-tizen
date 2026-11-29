import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isValidVersion, setConfigVersion } from '../../scripts/set-version.ts';

test('versions follow the Tizen limits', () => {
    for (const version of ['0.0.0', '12.4.3', '255.255.65535']) assert.ok(isValidVersion(version), version);
    for (const version of ['', '12.4', '12.4.3.1', 'v12.4.3', '256.0.0', '1.256.0', '1.2.65536', '1.2.x', ' 1.2.3', '1.2.3 ', '-1.2.3', '1..3']) {
        assert.ok(!isValidVersion(version), version);
    }
});

test('only the widget version of config.xml changes', () => {
    const config = '<?xml version="1.0" encoding="UTF-8"?>\n<widget xmlns="http://www.w3.org/ns/widgets" id="x" version="12.4.2" viewmodes="fullscreen">\n<tizen:application required_version="7.0"/>';
    const updated = setConfigVersion(config, '12.4.3');

    assert.ok(updated?.includes('<?xml version="1.0"'));
    assert.ok(updated?.includes('id="x" version="12.4.3" viewmodes'));
    assert.ok(updated?.includes('required_version="7.0"'));
    assert.equal(setConfigVersion('<widget id="x">', '1.0.0'), null);
});
