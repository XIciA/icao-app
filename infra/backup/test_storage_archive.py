import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('storage', Path(__file__).with_name('verify-storage-archive.py'))
storage = importlib.util.module_from_spec(spec); spec.loader.exec_module(storage)


class StorageDumpTests(unittest.TestCase):
    def test_copy_escapes_preserve_json_backslashes_and_unicode(self):
        self.assertEqual(storage.decode_copy(r'中\\文\t文件\n下一行'), '中\\文\t文件\n下一行')
        self.assertIsNone(storage.decode_copy(r'\N'))
        self.assertEqual(storage.decode_copy(r'\101'), 'A')

    def test_table_extraction_ignores_other_sql(self):
        rows = list(storage.object_rows(['SET statement_timeout = 0;\n',
            'COPY storage.objects (bucket_id, name, version, metadata) FROM stdin;\n',
            'audio\tfile.mp3\tv1\t{"size":12}\n', '\\.\n', 'SELECT 1;\n']))
        self.assertEqual(rows, [{'bucket_id':'audio','name':'file.mp3','version':'v1','metadata':'{"size":12}'}])

    def test_truncated_stream_fails(self):
        with self.assertRaises(RuntimeError):
            list(storage.object_rows(['COPY storage.objects (name) FROM stdin;\n', 'file\n']))

    def test_missing_table_fails(self):
        with self.assertRaises(RuntimeError): list(storage.object_rows(['SELECT 1;\n']))


if __name__ == '__main__': unittest.main()
