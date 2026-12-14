import assert from 'node:assert/strict';
import {validateAI} from '../app/src/main/assets/www/learning.js';
import {buildBackup, readBackup, exportVocabCSV, exportAnkiTSV, buildAutoBackupEntry, restoreAutoBackupEntry} from '../app/src/main/assets/www/backup.js';
import {parsePublication} from '../app/src/main/assets/www/engine.js';

const sc = validateAI('SCENARIOS', {
 scenarios: [
  {scene: '职场沟通', sentence: 'She hesitated before signing the contract.', translation: '她在签合同前犹豫了一下。', target: 'hesitated'},
  {scene: '无效例句', sentence: 'Nothing here matches.', translation: '无', target: 'hesitated'}
 ]
}, {word: 'hesitate'});
assert.equal(sc.scenarios.length, 1);
assert.equal(sc.scenarios[0].target, 'hesitated');
assert.throws(() => validateAI('SCENARIOS', {scenarios: [{scene: 'A', sentence: 'No target word here.', target: 'missing'}]}, {word: 'missing'}));

const wl = validateAI('WORD_LOOKUP', {lemma: 'ephemeral', pos: 'adj.', ipa: '/ɪˈfemərəl/', glossZh: '短暂的', scenarios: [{scene: '日常', sentence: 'Fame can be ephemeral.', translation: '名声可能转瞬即逝。', target: 'ephemeral'}]}, {word: 'ephemeral'});
assert.equal(wl.lemma, 'ephemeral');
assert.equal(wl.scenarios.length, 1);

const file = new File(['Chapter 1\n\nShe hesitated for a moment.'], 'Sample.txt', {type: 'text/plain'});
const book = await parsePublication(file);
const baseRows = {
 books: [book],
 files: [[book.id, file]],
 settings: [['prefs', {family: 'Georgia', size: 19, leading: 1.85, tracking: 0, para: 16, margin: 22, indent: 0, theme: 'paper', flow: 'scroll', tapZone: 22}]],
 senses: [{id: 's1', kind: 'word', lemma: 'hesitate', pos: 'v.', ipa: '/ˈhezɪteɪt/', glossZh: '犹豫', status: 'LEARNING', createdAt: 1000, scenarios: sc.scenarios}],
 examples: [], favorites: [{id: 's1', kind: 'word', senseId: 's1', createdAt: 1000}], marks: [], history: [], occurrences: [], translations: [],
 reviewCards: [], reviewLogs: [], reviewSessions: [], activityDays: [], wordProgress: []
};

// Incremental backup omits known book file, restores using existingFiles
const incBlob = await buildBackup(baseRows, {incremental: true, knownBookIds: [book.id]});
const fullBlob = await buildBackup(baseRows);
assert.ok(incBlob.size < fullBlob.size);
const restoredInc = await readBackup(incBlob, new Map(baseRows.files));
assert.equal(restoredInc.manifest.incremental, true);
assert.equal(restoredInc.rows.senses[0].scenarios[0].target, 'hesitated');
await assert.rejects(() => readBackup(incBlob, new Map()));

// Auto backup roundtrip
const autoEntry = buildAutoBackupEntry(baseRows);
const restoredAuto = restoreAutoBackupEntry(autoEntry, baseRows);
assert.equal(restoredAuto.senses[0].scenarios.length, 1);

// CSV & Anki exports
const csv = exportVocabCSV(baseRows);
assert.ok(csv.startsWith('\uFEFF') && csv.includes('hesitate') && csv.includes('职场沟通'));
const tsv = exportAnkiTSV(baseRows);
assert.ok(tsv.startsWith('#separator:tab') && tsv.includes('hesitate') && tsv.includes('She hesitated before signing the contract.'));

console.log('PASS M16 incremental/auto backup, CSV/Anki exports, collection lookup & scenario validation');
