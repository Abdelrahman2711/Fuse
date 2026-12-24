import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseIntakeQuestions, STANDARD_INTAKE_QUESTIONS } from './intake.ts';

const item = (id: string, change: object = {}) => ({
  id,
  title: `Question ${id}`,
  selectionType: 'single',
  options: [
    { value: 'a', label: 'A' },
    { value: 'b', label: 'B' },
  ],
  allowCustomInput: true,
  ...change,
});
const three = [item('1'), item('2'), item('3')];

test('questions are found in plain JSON, in a code fence, in an object, and between sentences', () => {
  const json = JSON.stringify(three, null, 2);
  const expected = three.map((question) => ({ ...question, subtitle: null }));
  for (const answer of [
    json,
    `\`\`\`json\n${json}\n\`\`\``,
    JSON.stringify({ questions: three }),
    `Here are the questions:\n${json}\nTell me what you think.`,
  ]) {
    assert.deepEqual(parseIntakeQuestions(answer), expected);
  }
});

test('broken questions are dropped, extras are cut, and too few usable ones count as no answer', () => {
  const parsed = parseIntakeQuestions(
    JSON.stringify([
      item('1', { subtitle: '  Help  ', selectionType: 'multiple', extra: 1 }),
      item('1', { title: 'Same id' }),
      item('no-title', { title: ' ' }),
      item('one-option', { options: [{ value: 'a', label: 'A' }] }),
      item('2', { selectionType: 'many', options: [{ label: 'X' }, { label: 'X' }, { label: 'Y' }, 'z', null] }),
      item('3', { title: 'x'.repeat(900) }),
      item('4'),
      item('5'),
    ]),
  );
  assert.deepEqual(parsed?.map(({ id }) => id), ['1', '2', '3', '4']);
  assert.deepEqual([parsed?.[0]?.subtitle, parsed?.[0]?.selectionType], ['Help', 'multiple']);
  assert.equal(parsed?.[1]?.selectionType, 'single');
  assert.deepEqual(parsed?.[1]?.options, [{ value: 'X', label: 'X' }, { value: 'Y', label: 'Y' }]);
  assert.equal(parsed?.[2]?.title.length, 200);

  for (const answer of ['', 'I need more detail.', '[1, 2', '{}', 'null', JSON.stringify(three.slice(1))]) {
    assert.equal(parseIntakeQuestions(answer), null);
  }
});

test('the standard questions pass the same rules', () => {
  assert.deepEqual(parseIntakeQuestions(JSON.stringify(STANDARD_INTAKE_QUESTIONS)), STANDARD_INTAKE_QUESTIONS);
});
