import assert from 'node:assert/strict';
import test from 'node:test';
import { applyPreset, DEFAULTS, normalize, sectionProfile, validateMotionConfig } from '../public/off-experience/js/config.js';
import { compositionRanges, phaseFor, phaseProgress, takeDirection } from '../public/off-experience/js/motion.js';

test('Versioned configurations migrate legacy controls and enforce the motion-only schema', () => {
  const stored = normalize({ intensity: 51, speed: 117, reverse: false, parallax: false });
  assert.equal(stored.preset, 'OFF SIGNATURE');
  assert.equal(stored.global.intensity, 51);
  assert.equal(stored.global.speed, 117);
  assert.equal(stored.global.reverse, false);
  assert.equal(stored.global.parallax, false);
  assert.deepEqual(validateMotionConfig(stored), stored);
  for (const invalid of [
    { schemaVersion: 1 },
    { schemaVersion: 2, global: { enterStart: 101 } },
    { schemaVersion: 2, global: { devices: { mobile: { price: 25000 } } } },
    { schemaVersion: 2, sections: { sauna: { phases: { heading: { start: 50, end: 49 } } } } },
    { schemaVersion: 2, sections: { sauna: { dependencies: { heading: 'photo', photo: 'heading' } } } },
  ]) assert.equal(validateMotionConfig(invalid), null);
});

test('Device and section overrides preserve linked choreography when a photo is customized', () => {
  const settings = normalize({
    global: { intensity: 54, devices: { mobile: { intensity: 72 } } },
    sections: { bedrooms: { override: { intensity: 81 }, dependencies: { heading: 'photo' } } },
    photoEffects: { 'bedrooms:bedroom': { photo: 'layered', phases: { photo: { start: 60, end: 99 } } } },
  });
  assert.equal(sectionProfile(settings, 'sauna', 'sauna').controls.intensity, 54);
  assert.equal(sectionProfile(settings, 'sauna', 'sauna', 'mobile').controls.intensity, 72);
  const bedrooms = sectionProfile(settings, 'bedrooms', 'bedroom', 'mobile');
  assert.equal(bedrooms.controls.intensity, 81);
  assert.equal(bedrooms.photo, 'layered');
  assert.deepEqual(bedrooms.phases.photo, DEFAULTS.sections.bedrooms.phases.photo);
  const [photoStart, photoEnd] = phaseFor(bedrooms, 'photo');
  const [headingStart] = phaseFor(bedrooms, 'heading');
  assert.ok(headingStart > photoStart && headingStart < photoEnd);
});

test('Reverse reveal is independent of entry and departure, with motion visible halfway through the frame', () => {
  const fireplace = sectionProfile(normalize(DEFAULTS), 'fireplace', 'fireplace');
  const viewport = 844;
  const top = 3000;
  const size = 520;
  const ranges = compositionRanges(top, size, viewport, 6200, fireplace.controls);
  assert.notDeepEqual(ranges.forward, ranges.reverse);
  assert.ok(ranges.exit[0] > ranges.reverse[1]);
  const halfway = top - viewport + size / 2;
  const [start, end] = ranges.reverse;
  const position = (halfway - start) / (end - start);
  const reveal = phaseProgress(position, phaseFor(fireplace, 'photo'), fireplace.controls.easing, true);
  assert.ok(reveal > .3 && reveal < .82);
  assert.equal(compositionRanges(6700, 520, viewport, 6200, fireplace.controls).forward[1], 6200);
});

test('Reverse delay retimes only the reverse travel when enabled', () => {
  const legacy = normalize(DEFAULTS);
  const overridden = validateMotionConfig({
    schemaVersion: 2,
    global: { reverseTiming: true, reverseDelay: 180, reverseSmoothing: 20, reverseEasing: 'cinema' },
  });
  assert.equal(takeDirection(.5, 600, legacy.global, true), .5);
  assert.equal(takeDirection(.5, 600, overridden.global, false), .5);
  assert.ok(takeDirection(.5, 600, overridden.global, true) > .5);
  assert.equal(takeDirection(0, 600, overridden.global, true), 0);
  assert.equal(takeDirection(1, 600, overridden.global, true), 1);
});

test('Artistic presets change the leader, ordering, photograph treatment and transition', () => {
  const profiles = ['LIGHT', 'DYNAMIC', 'CINEMATIC', 'OFF SIGNATURE'].map(preset => {
    const settings = applyPreset(DEFAULTS, preset);
    assert.deepEqual(validateMotionConfig(settings), settings);
    return settings.sections.living;
  });
  assert.equal(new Set(profiles.map(profile => profile.lead)).size, profiles.length);
  assert.equal(new Set(profiles.map(profile => JSON.stringify(profile.phases))).size, profiles.length);
  assert.equal(new Set(profiles.map(profile => profile.photo)).size, profiles.length);
  assert.ok(applyPreset(DEFAULTS, 'STATIC').global.enabled === false);
});
