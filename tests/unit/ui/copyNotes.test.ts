import { expect, test } from 'vitest';
import { floorsNotes, notesText } from '../../../src/ui/copyNotes';
import { note } from '../model/items';

const of = (number: number, title: string, text: string) => note(`n${number}`, 1, 1, { number, title, text });

test('a note is a heading and its text, with the lines and breaks it has', () => {
  expect(notesText([of(3, "Robbers' niche", 'line one\nline two\n\nnext')])).toEqual({
    html: "<h3>3. Robbers' niche</h3><p>line one<br>line two</p><p>next</p>",
    plain: "3. Robbers' niche\nline one\nline two\n\nnext",
  });
});

test('they come by number, not in the order they were written', () => {
  const { html, plain } = notesText([of(10, 'Ten', ''), of(2, 'Two', 'b'), of(3, '', 'c')]);
  expect(html).toBe('<h3>2. Two</h3><p>b</p><h3>3.</h3><p>c</p><h3>10. Ten</h3>');
  expect(plain).toBe('2. Two\nb\n\n3.\nc\n\n10. Ten');
});

test('signs of a web page come out as they were typed, and empty lines make no empty paragraphs', () => {
  expect(notesText([of(1, 'A <b> & "c"', '\n\n<script>x</script> &amp;\n \n\n  end  \n')])).toEqual({
    html: '<h3>1. A &lt;b&gt; &amp; "c"</h3><p>&lt;script&gt;x&lt;/script&gt; &amp;amp;</p><p>end</p>',
    plain: '1. A <b> & "c"\n<script>x</script> &amp;\n\nend',
  });
  expect(notesText([])).toEqual({ html: '', plain: '' });
});

test('the notes of a building stand under the name of their floor', () => {
  expect(notesText([of(2, 'Two', 'b'), of(1, 'One', '')], 'Inn & yard')).toEqual({ html: '<h2>Inn &amp; yard</h2><h3>1. One</h3><h3>2. Two</h3><p>b</p>', plain: 'INN & YARD\n\n1. One\n\n2. Two\nb' });
  expect(floorsNotes([{ floor: 'Up', notes: [of(1, 'A', '')] }, { floor: 'Empty', notes: [] }, { floor: 'Down', notes: [of(1, 'B', '')] }])).toEqual({ html: '<h2>Up</h2><h3>1. A</h3><h2>Down</h2><h3>1. B</h3>', plain: 'UP\n\n1. A\n\n\nDOWN\n\n1. B' });
});
