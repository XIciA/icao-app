"""Pure, local tests for the importer. No source library, TTS, network or credentials required."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from readings import image_path
from seed import Package, embedded_json
from voice import clean, narrate, number_lines, sentences, speech_parts


class TestNarration(unittest.TestCase):
    def test_numbers_and_phonetics_are_audio_only(self):
        raw = 'At 1,200 ft the **A320** was at Vapp -5 kt.'
        line, = sentences(raw)
        self.assertEqual(line, 'At 1,200 ft the A320 was at Vapp -5 kt.')
        self.assertEqual(narrate(line),'At 1,200 feet the A- three twenty was at V approach minus 5 knots.')
        self.assertEqual(narrate('A/THR, IAE, 2 300 ft/min'), 'autothrust, I A- E, 2300 feet per minute')
        self.assertEqual(narrate('FUEL MODE SELector'), 'fuel mode selector')
        self.assertEqual(narrate('SAT and CAT'), 'SAT and CAT')

    def test_aircraft_family_and_acronyms(self):
        self.assertEqual(narrate('A321neo and A319ceo.'), 'A- three twenty one neo and A- three nineteen C E O.')
        self.assertEqual(narrate('AP and ATC.'), 'A- P and A- T C.')
        self.assertIn('hundred, seven one dash 6 0 3 0',narrate('SB A300-600 71-6030'))
        self.assertIn('M M O plus 0.02',narrate('M  MO  +0.02'))

    def test_radio_acronyms_keep_printed_text(self):
        raw = 'FCOM, ATIS, ACARS and VMCA.'
        line, = sentences(raw)
        self.assertEqual(line, raw)
        self.assertEqual(narrate(line), 'ef com, eigh tiss, eigh cars and V M C eigh.')

    def test_paragraph_boundaries(self):
        en = '1. Perform the check (fig.1). Check 3.8 degrees. Is it clear?'
        self.assertEqual(sentences(en), ['1. Perform the check (fig.1).', 'Check 3.8 degrees.', 'Is it clear?'])
        self.assertEqual(clean('* **Read** [title](https://example.invalid/).'), 'Read title.')
        self.assertEqual(narrate('See (fig.1).').replace(' .','.'),'See.')
        self.assertIn('at point one',narrate('runway threshold **①**.'))

    def test_long_input_loses_no_words(self):
        text=' '.join(f'word{i}' for i in range(124))
        parts=list(speech_parts(text))
        self.assertTrue(all(len(p)<=290 for p in parts))
        self.assertEqual(' '.join(' '.join(parts).split()),text)


class TestFiles(unittest.TestCase):
    def test_input_sequence_and_javascript_data(self):
        with TemporaryDirectory() as temp:
            path=Path(temp)/'example'
            path.write_text('1 first\n2 \n3 third')
            self.assertEqual(number_lines(path), {1:'first',2:'',3:'third'})
            path.write_text('1 first\n3 third')
            with self.assertRaises(ValueError):
                number_lines(path)
            path.write_text('window.DATA={"title":"demo"}; throw new Error("not executed")')
            self.assertEqual(embedded_json(path,'window.DATA='), {'title':'demo'})

    def test_images_must_be_in_article_library(self):
        with TemporaryDirectory() as temp:
            root=Path(temp)
            (root/'assets').mkdir()
            (root/'assets/example.jpg').write_bytes(b'test')
            (root/'private.jpg').write_bytes(b'test')
            self.assertEqual(image_path(root,'![](assets/example.jpg)').name,'example.jpg')
            with self.assertRaises(ValueError):
                image_path(root,'![](assets/../private.jpg)')

    def test_reject_atc_metadata_and_bad_timing(self):
        package=Package.__new__(Package)
        item={'id':'atc-case','kind':'listen','duration':2,
              'lines':[{'en':'First.','start':0,'end':1},{'en':'Next.','start':1,'end':2}]}
        with self.assertRaises(ValueError):
            package.check({**item,'source':'internal'})
        item['lines'][1]['start']=.999
        with self.assertRaises(ValueError):
            package.check(item)


if __name__=='__main__':
    unittest.main()
