import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONSTANTS, CREDIT_COSTS } from '../src/constants.ts';

const read = (p: string) => JSON.parse(readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8'));
test('constants.ts matches packages/contract/constants.json', () => assert.deepEqual(JSON.parse(JSON.stringify(CONSTANTS)), read('packages/contract/constants.json')));
test('credit costs copy matches config/credit-costs.json', () => assert.deepEqual(JSON.parse(JSON.stringify(CREDIT_COSTS)), read('config/credit-costs.json')));
