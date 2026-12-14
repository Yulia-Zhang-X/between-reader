import assert from 'node:assert/strict';
import {modelFor, aiKey, requestBody} from '../app/src/main/assets/www/ai.js';
import {validateAI} from '../app/src/main/assets/www/learning.js';
import {localDay, readingSpeed, summarizeActivity, learningOverview} from '../app/src/main/assets/www/insights.js';

const cfg = {base: 'https://example.com', model: 'default-model', models: {lookup: 'mini-model', translate: '', report: 'pro-model'}, jsonMode: true};
assert.equal(modelFor('LOOKUP', cfg), 'mini-model');
assert.equal(modelFor('ASK', cfg), 'mini-model');
assert.equal(modelFor('TRANSLATE', cfg), 'default-model');
assert.equal(modelFor('REPORT', cfg), 'pro-model');
assert.notEqual(aiKey('ASK', {q: 1}, cfg), aiKey('ASK', {q: 1}, {...cfg, models: {lookup: 'other'}}));
assert.equal(requestBody('REPORT', {text: 'hi'}, 'pro-model', true).max_tokens, 3200);

const askRes = validateAI('ASK', {answer: '因为动作发生在过去之前。', keyPoint: '过去完成时', simpleEnglish: 'It happened earlier.'}, {});
assert.equal(askRes.keyPoint, '过去完成时');
assert.throws(() => validateAI('ASK', {answer: ''}, {}));

const reportRes = validateAI('REPORT', {
 summary: '本章讲述了主人公初次拜访。',
 vocab: [{word: 'reluctant', pos: 'adj.', glossZh: '不情愿的', note: '表犹豫'}, {bad: 1}],
 idioms: [{expression: 'in vain', glossZh: '徒劳', example: 'He tried in vain.'}],
 longSentences: [{sentence: 'Though tired, she kept walking.', analysis: '让步状语从句', translation: '虽然累了，她仍继续走。'}],
 quotes: [{sentence: 'Time waits for no one.', translation: '岁月不待人。', reason: '哲理'}],
 questions: [
  {question: 'Why did she continue?', options: ['A', 'B', 'C', 'D'], answerIndex: 1, explanation: '解析'},
  {question: 'Bad', options: ['Only one'], answerIndex: 0}
 ]
}, {});
assert.equal(reportRes.vocab.length, 1);
assert.equal(reportRes.questions.length, 1);

assert.equal(readingSpeed(50, 5000), null);
assert.equal(readingSpeed(180, 60000), 180);
assert.equal(readingSpeed(30, 12000), 150);

const now = new Date(2026, 11, 14, 15).getTime();
const d0 = localDay(now), d1 = localDay(now - 86400000), d2 = localDay(now - 2 * 86400000);
const records = [
 {id: d0 + ':b1', bookId: 'b1', day: d0, readMs: 60000, listenMs: 10000, lookups: 1, ranges: {c1: [[0, 150]]}},
 {id: d1 + ':b1', bookId: 'b1', day: d1, readMs: 60000, listenMs: 0, lookups: 2, ranges: {c1: [[150, 270]]}},
 {id: d2 + ':b1', bookId: 'b1', day: d2, readMs: 30000, listenMs: 0, lookups: 1, ranges: {c1: [[270, 330]]}}
];
const data = {
 senses: [
  {id: 's1', kind: 'word', lemma: 'reluctant', status: 'KNOWN', createdAt: now},
  {id: 's2', kind: 'word', lemma: 'ephemeral', status: 'LEARNING', createdAt: now - 86400000}
 ],
 examples: [{senseId: 's1', anchor: {bookId: 'b1', chapterId: 'c1', start: 0, end: 9}}],
 favorites: [{id: 'f1', kind: 'sentence', anchor: {bookId: 'b1', chapterId: 'c1', start: 0, end: 20}}],
 marks: [],
 reviewCards: [{id: 's2', stability: 12}],
 reviewLogs: [{id: 'l1', cardId: 's2', at: now, rating: 3, undone: false}],
 wordProgress: []
};
const books = [{id: 'b1', title: 'Book One', completed: true, chapters: [{id: 'c1', length: 100}], position: {chapterId: 'c1', offset: 100}}];
const sum7 = summarizeActivity(records, data, 7, now);
assert.equal(sum7.words, 330);
assert.equal(sum7.readMs, 150000);
assert.equal(sum7.readingSpeed, 132);

const ov = learningOverview(records, data, books, now);
assert.equal(ov.today.readingSpeed, 150);
assert.equal(ov.today.newWords, 1);
assert.equal(ov.today.reviewed, 1);
assert.equal(ov.streak, 3);
assert.equal(ov.totals.allWords, 330);
assert.equal(ov.totals.allSpeed, 132);
assert.equal(ov.totals.estimatedMastered, 2);
assert.equal(ov.totals.finishedBooks, 1);
assert.equal(ov.heatmap.length, 364);
assert.equal(ov.bookOutcomes[0].speed, 132);
assert.equal(ov.trends.speeds.length, 3);

console.log('PASS M14 model routing/ASK/REPORT validation, reading speed xx 词/min, streak, heatmap and book outcomes');
