import unittest
from pathlib import Path
from unittest.mock import patch

from browser_cleanup import RETRY_DELAYS, disposable_directory, remove_test_directory


class BrowserCleanupTests(unittest.TestCase):
    def test_transient_lock_retries(self):
        with patch('browser_cleanup.shutil.rmtree', side_effect=[PermissionError('locked'), PermissionError('locked'), None]) as remove, patch('browser_cleanup.time.sleep') as sleep:
            remove_test_directory('test-directory')
        self.assertEqual(remove.call_count, 3)
        self.assertEqual(sleep.call_count, 2)

    def test_persistent_lock_is_not_hidden(self):
        with patch('browser_cleanup.shutil.rmtree', side_effect=PermissionError('locked')) as remove, patch('browser_cleanup.time.sleep'):
            with self.assertRaises(PermissionError):
                remove_test_directory('test-directory')
        self.assertEqual(remove.call_count, len(RETRY_DELAYS) + 1)

    def test_real_directory_removed_on_success(self):
        with disposable_directory(prefix='webpulse-cleanup-test-') as directory:
            path = Path(directory)
            (path / 'acceptance.sqlite3').write_bytes(b'test')
        self.assertFalse(path.exists())

    def test_real_directory_removed_on_test_failure(self):
        with self.assertRaisesRegex(ValueError, 'original failure'):
            with disposable_directory(prefix='webpulse-cleanup-test-') as directory:
                path = Path(directory)
                raise ValueError('original failure')
        self.assertFalse(path.exists())

    def test_original_failure_preserved_when_cleanup_also_fails(self):
        with patch('browser_cleanup.tempfile.mkdtemp', return_value='test-directory'), patch('browser_cleanup.remove_test_directory', side_effect=PermissionError('locked')):
            with self.assertRaisesRegex(ValueError, 'original failure') as error:
                with disposable_directory(prefix='webpulse-cleanup-test-'):
                    raise ValueError('original failure')
        self.assertIn('cleanup also failed', error.exception.__notes__[0])
