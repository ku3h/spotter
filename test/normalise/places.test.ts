import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseLocation, where, whereKeys } from '../../src/normalise/places.ts';

const read = (raw: string) => parseLocation(raw).map((p) => [p.city, p.region, p.country, p.remote]);

describe('parseLocation', () => {
  it('reads city, state and country from the right', () => {
    assert.deepEqual(read('San Francisco, CA'), [['San Francisco', 'CA', 'US', false]]);
    assert.deepEqual(read('Florham Park - New Jersey - United States'), [['Florham Park', 'NJ', 'US', false]]);
    assert.deepEqual(read('San Mateo, CA United States'), [['San Mateo', 'CA', 'US', false]]);
    assert.deepEqual(read('Stuttgart, BW, Germany'), [['Stuttgart', 'BW', 'DE', false]]);
    assert.deepEqual(read('bangalore, India'), [['bangalore', null, 'IN', false]]);
    assert.deepEqual(read('Japan, Tokyo'), [['Tokyo', null, 'JP', false]]);
  });

  it('knows big cities written alone, and that a lone "New York" is the city', () => {
    assert.deepEqual(read('London'), [['London', null, 'GB', false]]);
    assert.deepEqual(read('New York'), [['New York', 'NY', 'US', false]]);
    assert.deepEqual(read('Washington, D.C.'), [['Washington', 'DC', 'US', false]]);
  });

  it('tells a state from a country by the city: Denver, CO and Bogotá, CO', () => {
    assert.deepEqual(read('Denver, CO'), [['Denver', 'CO', 'US', false]]);
    assert.deepEqual(read('Bogotá, CO'), [['Bogotá', null, 'CO', false]]);
    assert.deepEqual(read('London, ON'), [['London', 'ON', 'CA', false]]);
  });

  it('splits several places in one string', () => {
    assert.deepEqual(read('San Francisco, CA | New York City, NY'), [
      ['San Francisco', 'CA', 'US', false],
      ['New York City', 'NY', 'US', false],
    ]);
    assert.deepEqual(read('Seattle, Toronto').map((p) => p[2]), ['US', 'CA']);
    assert.deepEqual(read('US-NYC; Canada-Toronto').map((p) => p[2]), ['US', 'CA']);
  });

  it('reads remote work, with or without a place', () => {
    assert.deepEqual(read('Remote (United States | Canada)'), [
      [null, null, 'US', true],
      [null, null, 'CA', true],
    ]);
    assert.deepEqual(read('US - Remote'), [[null, null, 'US', true]]);
    assert.deepEqual(read('Remote - US: Select locations'), [[null, null, 'US', true]]);
    assert.deepEqual(read('Ontario - Remote'), [[null, 'ON', 'CA', true]]);
    assert.deepEqual(read('Remote, EMEA'), [[null, null, null, true]]);
  });

  it('drops what isn’t a place', () => {
    assert.deepEqual(read('Hybrid'), []);
    assert.deepEqual(read('New York, NY (HQ)'), [['New York', 'NY', 'US', false]]);
    assert.deepEqual(read('London Office'), [['London', null, 'GB', false]]);
    assert.deepEqual(read('San Francisco - SF4'), [['San Francisco', 'CA', 'US', false]]);
  });
});

describe('where', () => {
  it('uses the board’s country when the places don’t name one, and its workplace for remote', () => {
    assert.deepEqual(where(['Wernau'], null, 'DE').countries, ['DE']);
    assert.deepEqual(where([], 'remote', null), { places: [], remote: true, countries: [], keys: [] });
  });

  it('makes keys for country, state and city', () => {
    assert.deepEqual(where(['Brooklyn, NY', 'Bengaluru, India'], null, null).keys, ['c:us', 'r:us-ny', 't:brooklyn', 'c:in', 't:bangalore']);
  });
});

describe('whereKeys', () => {
  it('reads a country, a state or province, or a city', () => {
    assert.deepEqual(whereKeys('US'), ['c:us']);
    assert.deepEqual(whereKeys('united kingdom'), ['c:gb']);
    assert.deepEqual(whereKeys('California'), ['r:us-ca', 't:california']);
    assert.deepEqual(whereKeys('New York'), ['r:us-ny', 't:new york']);
    assert.deepEqual(whereKeys('Zürich'), ['t:zurich']);
    assert.deepEqual(whereKeys('NYC'), ['t:new york']);
  });
});
