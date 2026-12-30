import assert from 'node:assert/strict';
import test from 'node:test';
import { inspect } from 'node:util';
import { onboarding, validateMode } from '../src/onboarding.mjs';

// Pure unit tests for the onboarding copy and the mode check. They use no home directory,
// host settings, Git repository or network. Bot folders are synthetic strings, because
// validateMode judges the shape of a path and never reads the disk.
const languages = ['en', 'ko'];
const modes = ['existing-bot', 'new-bot', 'agent-only'];
const botHome = '/synthetic/bots/helper';
const count = text => [...text].length;

function strings(lang) {
  const { question, choices, agentQuestion } = onboarding(lang);
  return [question, agentQuestion, ...choices.flatMap(({ label, description }) => [label, description])];
}

function option(lang, mode) {
  const { label, description } = onboarding(lang).choices.find(choice => choice.mode === mode);
  return { label, description, text: label + '. ' + description };
}

// True when a single sentence of the text matches every pattern.
const says = (text, ...patterns) => text.split(/(?<=[.?!])\s+/)
  .some(sentence => patterns.every(pattern => pattern.test(sentence)));

test('English is the default and other languages are refused', () => {
  assert.deepEqual(onboarding(), onboarding('en'));
  assert.deepEqual(onboarding(undefined), onboarding('en'));
  assert.notDeepEqual(onboarding('ko'), onboarding('en'));
  for (const lang of ['', 'EN', 'Ko', 'ko-KR', 'en_US', 'ja', ' ko', 'ko ', '__proto__', 'constructor', 'toString', null]) {
    assert.throws(() => onboarding(lang), /--lang en or --lang ko/, 'accepted language ' + inspect(lang));
  }
});

for (const lang of languages) {
  test(lang + ' copy keeps the public shape with the three modes in wizard order', () => {
    const copy = onboarding(lang);
    assert.deepEqual(Object.keys(copy).sort(), ['agentQuestion', 'choices', 'question']);
    assert(Array.isArray(copy.choices));
    // The wizard maps the answers 1, 2 and 3 to this order.
    assert.deepEqual(copy.choices.map(choice => choice.mode), modes);
    for (const choice of copy.choices) {
      assert.deepEqual(Object.keys(choice).sort(), ['description', 'label', 'mode']);
      // Shown as "1. label — description".
      assert.doesNotMatch(choice.label, /[.?!:]$/);
      assert.match(choice.description, /\.$/);
    }
    const all = strings(lang);
    for (const text of all) {
      assert.equal(typeof text, 'string');
      assert.notEqual(text, '');
      assert.equal(text, text.trim());
      assert.doesNotMatch(text, /[\x00-\x1f\x7f]/);
    }
    assert.equal(new Set(all).size, all.length);
    assert.match(copy.question, /\?$/);
    assert.match(copy.agentQuestion, /\?$/);
  });
}

test('each caller gets a private copy', () => {
  for (const lang of languages) {
    const first = onboarding(lang), second = onboarding(lang);
    assert.deepEqual(second, first);
    assert.notEqual(second, first);
    assert.notEqual(second.choices, first.choices);
    second.choices.forEach((choice, index) => assert.notEqual(choice, first.choices[index]));
    second.question = second.agentQuestion = 'changed';
    second.choices[0].mode = 'remote-bot';
    second.choices[1].label = 'changed';
    second.choices.length = 1;
    assert.deepEqual(onboarding(lang), first);
  }
  assert.throws(() => validateMode({ mode: 'remote-bot' }), /--mode/);
  assert.equal(validateMode({ mode: 'existing-bot', botHome }), 'existing-bot');
});

test('the copy says bot, never super agent', () => {
  for (const lang of languages) {
    for (const text of strings(lang)) assert.doesNotMatch(text, /super[\s-]*agent|[슈수]퍼[\s-]*에이전트/i);
  }
});

test('English and Korean copy are not mixed up', () => {
  for (const text of strings('en')) assert.doesNotMatch(text, /\p{Script=Hangul}/u);
  for (const text of strings('ko')) assert.match(text, /\p{Script=Hangul}/u);
});

test('the first option adds one skill to an existing bot', () => {
  const en = option('en', 'existing-bot'), ko = option('ko', 'existing-bot');
  assert.match(en.label, /\bexisting bot\b/i);
  assert.match(en.label, /\b(one|1|a single) skill\b/i);
  assert.doesNotMatch(en.label, /\bnew\b|Claude|Codex/i);
  assert.match(ko.label, /기존 봇/);
  assert.match(ko.label, /스킬\s*(1개|하나|한 개)/);
  assert.doesNotMatch(ko.label, /새 봇|Claude|Codex/);
});

test('the second option creates a local folder for a new bot, not an online account or service', () => {
  const en = option('en', 'new-bot'), ko = option('ko', 'new-bot');
  assert.match(en.label, /\bnew bot\b/i);
  assert.match(en.label, /\bfolder\b/i);
  assert.match(en.text, /\blocal\b|\bthis computer\b/i);
  assert.doesNotMatch(en.label, /\bexisting\b|Claude|Codex/i);
  assert(says(en.description, /\b(no|not|never|without)\b/i, /\bonline\b/i, /\baccounts?\b/i, /\bservices?\b/i));
  assert.match(ko.label, /새 봇/);
  assert.match(ko.label, /폴더/);
  assert.match(ko.text, /로컬|이 컴퓨터/);
  assert.doesNotMatch(ko.label, /기존|Claude|Codex/);
  assert(says(ko.description, /온라인/, /계정/, /서비스/, /않/));
});

test('the third option connects only Claude Code or Codex CLI and leaves bots alone', () => {
  const en = option('en', 'agent-only'), ko = option('ko', 'agent-only');
  for (const { label } of [en, ko]) {
    assert.match(label, /Claude Code/);
    assert.match(label, /Codex CLI/);
  }
  assert.match(en.label, /\bonly\b/i);
  assert.doesNotMatch(en.label, /\bbot\b/i);
  assert(says(en.description, /\b(no|not|never|without)\b/i, /\bbot\b/i));
  assert.match(ko.label, /만 연결/);
  assert.doesNotMatch(ko.label, /봇/);
  assert(says(ko.description, /봇/, /않/));
});

test('the follow-up asks in one short line which coding tool to connect', () => {
  const en = onboarding('en').agentQuestion, ko = onboarding('ko').agentQuestion;
  assert.match(en, /^Which coding tool\b.*\bconnect\b/i);
  assert.match(ko, /코딩 도구.*연결/);
  for (const text of [en, ko]) {
    assert(count(text) <= 60, text);
    // The wizard appends the accepted answers itself: " [claude/codex] ".
    assert.doesNotMatch(text, /[[\]]/);
  }
});

test('the copy stays short enough to scan in a terminal', () => {
  for (const lang of languages) {
    const { question, choices } = onboarding(lang);
    assert(count(question) <= 60, question);
    for (const { label, description } of choices) {
      assert(count(label) <= 40, label);
      assert(count(description) <= 160, description);
    }
  }
});

test('every offered mode is accepted and returned', () => {
  for (const lang of languages) {
    for (const { mode } of onboarding(lang).choices) {
      assert.equal(validateMode({ mode, botHome: mode === 'existing-bot' ? botHome : undefined }), mode);
    }
  }
  assert.equal(validateMode({ mode: 'new-bot' }), 'new-bot');
  assert.equal(validateMode({ mode: 'agent-only' }), 'agent-only');
});

test('unknown modes are refused with the list of real modes', () => {
  const unknown = [undefined, null, '', 'existing', 'bot', 'agent', 'existing_bot', 'Existing-Bot', 'NEW-BOT',
    ' new-bot', 'agent-only ', 'new-bot,agent-only', 'super-agent', 'remote-bot', '__proto__', 'constructor',
    1, true, {}, ['new-bot']];
  for (const mode of unknown) {
    // The mode is judged first, even when a usable bot folder comes with it.
    for (const home of [undefined, botHome]) {
      assert.throws(() => validateMode({ mode, botHome: home }), error => {
        assert.match(error.message, /--mode/);
        for (const known of modes) assert(error.message.includes(known), error.message);
        return true;
      }, 'accepted mode ' + inspect(mode));
    }
  }
});

test('an existing bot needs the absolute path of its folder', () => {
  const accepted = [botHome, '/bot', "/synthetic/owner home/editor's assistant", '/synthetic/봇/도우미',
    '/synthetic/bots/.helper'];
  for (const home of accepted) assert.equal(validateMode({ mode: 'existing-bot', botHome: home }), 'existing-bot');
  const refused = {
    missing: [undefined, null, '', 0, 42, true, {}, [botHome]],
    relative: ['helper', 'bots/helper', './helper', '../helper', '~', '~/helper', ' ' + botHome, 'file://' + botHome],
    root: ['/', '//', '/.', '/./', '/..', '/../..', '/bots/..', '/bots/../', '/synthetic/bots/../..'],
    control: [botHome + '\n', '\n' + botHome, '/synthetic/bots/\thelper', '/synthetic/bots/hel\x00per', botHome + '\r',
      '/synthetic/\x1b[2Kbots/helper', botHome + '\x7f'],
  };
  for (const [kind, homes] of Object.entries(refused)) {
    for (const home of homes) {
      assert.throws(() => validateMode({ mode: 'existing-bot', botHome: home }), /--bot-home.*absolute path/,
        'accepted ' + kind + ' bot folder ' + inspect(home));
    }
  }
  assert.throws(() => validateMode({ mode: 'existing-bot' }), /--bot-home.*absolute path/);
});

test('a bot folder is refused unless an existing bot is being connected', () => {
  for (const mode of ['new-bot', 'agent-only']) {
    assert.equal(validateMode({ mode, botHome: undefined }), mode);
    for (const home of [botHome, '', 'helper', '/']) {
      assert.throws(() => validateMode({ mode, botHome: home }), /--bot-home is only valid for --mode existing-bot/,
        mode + ' accepted bot folder ' + inspect(home));
    }
  }
});
