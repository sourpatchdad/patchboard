// Finding a city for the Clocks widget, from the zones the runtime knows and
// the cities Patchboard adds. Every one of those has to be a zone that works.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CITIES, findCities, placeLine } from '../../shared/cities.ts';
import { clockPlaces, zonesField } from '../../shared/fields.ts';

const zones = Intl.supportedValuesOf('timeZone');

test('every city has a time zone that saves', () => {
  assert.ok(CITIES.length > 150);
  for (const c of CITIES) {
    assert.ok(c.name && c.where, JSON.stringify(c));
    const line = placeLine(c.name, c.zone);
    assert.equal(zonesField.check(line), line, line);
    assert.equal(clockPlaces(line)[0].label, c.name);
  }
});

test('a city is found by its start, its country and without its accents', () => {
  const first = (q: string) => findCities(q, zones)[0];
  assert.equal(first('tok').zone, 'Asia/Tokyo');
  assert.equal(first('dallas').zone, 'America/Chicago');
  assert.equal(first('são pa').zone, 'America/Sao_Paulo');
  assert.equal(first('new york').zone, 'America/New_York');
  assert.match(first('Buenos').zone, /Buenos_Aires$/, 'old and new names for a zone both turn up');
  assert.equal(findCities('kolkata', zones).length, 1);
  assert.equal(findCities('kyiv', zones).length, 1);
  assert.equal(first('par').name, 'Paris');
  assert.ok(findCities('india', zones).some((c) => c.name === 'Mumbai'));
  assert.equal(findCities('birmingham', zones).length, 2, 'two cities of one name both show');
  assert.deepEqual(findCities('  ', zones), []);
  assert.deepEqual(findCities('zzzz', zones), []);
  assert.ok(findCities('a', zones).length <= 6);
});

test('a name never breaks the line it is saved in', () => {
  assert.equal(placeLine('Tokyo', 'Asia/Tokyo'), 'Asia/Tokyo');
  assert.equal(placeLine('', 'Asia/Tokyo'), 'Asia/Tokyo');
  assert.equal(placeLine('Mum, at home = nice', 'Europe/London'), 'Mum at home nice=Europe/London');
  const long = placeLine('x'.repeat(200), 'America/Argentina/Buenos_Aires');
  assert.ok(long.length <= 80);
  assert.equal(zonesField.check(long), long);
});
