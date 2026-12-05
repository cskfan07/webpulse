"""Strict cleanup for isolated browser test artifacts, including Windows locks."""
from contextlib import contextmanager
from pathlib import Path
import shutil
import tempfile
import time

# Allow transient Windows file handles to close after test process shutdown.
RETRY_DELAYS = (0.1, 0.2, 0.4, 0.8, 1.6, 2.0)


def remove_test_directory(directory):
    for delay in (*RETRY_DELAYS, None):
        try:
            shutil.rmtree(directory)
            return
        except FileNotFoundError:
            if not Path(directory).exists():
                return
            raise
        except PermissionError:
            if delay is None:
                raise
            time.sleep(delay)


@contextmanager
def disposable_directory(*, prefix):
    directory = tempfile.mkdtemp(prefix=prefix)
    try:
        yield directory
    except BaseException as original:
        try:
            remove_test_directory(directory)
        except OSError as cleanup_error:
            original.add_note(f'Test directory cleanup also failed: {directory}: {cleanup_error}')
        raise
    else:
        # Never report acceptance success if cleanup actually failed.
        remove_test_directory(directory)
