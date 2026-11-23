import { parseRankResult } from './rank-parser';

const allowed = new Set(['a', 'b', 'c']);

describe('parseRankResult', () => {
  it('extracts JSON from a fenced reply and drops ids that were not candidates', () => {
    const raw = `Here is the ranking:
\`\`\`json
{"schools":[
  {"id":"b","score":91,"why":["Fits the faculty","Inside the budget"]},
  {"id":"not-a-school","score":99,"why":["Invented","Also invented"]},
  {"id":"a","score":140,"why":["Direct partner","Teaches the subject","Extra note","Fourth","Fifth"]},
  {"id":"b","score":10,"why":["Duplicate","Ignored"]}
]}
\`\`\``;
    const rows = parseRankResult(raw, allowed);
    expect(rows.map((r) => r.id)).toEqual(['b', 'a']);
    expect(rows[1].score).toBe(100);
    expect(rows[1].why).toHaveLength(4);
    expect(rows[0].why[0]).toBe('Fits the faculty');
  });

  it('returns nothing when the payload is not JSON', () => {
    expect(parseRankResult('sorry, no ranking', allowed)).toEqual([]);
  });

  it('drops rows with fewer than two why bullets', () => {
    const raw = JSON.stringify({
      schools: [
        { id: 'c', score: 70, why: ['Only one'] },
        { id: 'a', score: 80, why: ['One', 'Two'] },
      ],
    });
    expect(parseRankResult(raw, allowed).map((r) => r.id)).toEqual(['a']);
  });
});
