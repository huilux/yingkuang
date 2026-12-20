"""Bounded process-group execution for Linux rendering parity."""
import os
import signal
import subprocess


def terminate_process_group(process, grace=10):
    if process.poll() is not None:
        return
    os.killpg(process.pid, signal.SIGTERM)
    try:
        process.wait(timeout=grace)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)
        try:
            process.wait(timeout=grace)
        except subprocess.TimeoutExpired:
            pass


def run_process_group(command, *, cwd, env, timeout, grace=10):
    process = subprocess.Popen(command, cwd=cwd, env=env, start_new_session=True)
    try:
        code = process.wait(timeout=timeout)
    except subprocess.TimeoutExpired as error:
        terminate_process_group(process, grace)
        raise RuntimeError(f"WebKit parity process timed out after {timeout}s") from error
    if code != 0:
        raise RuntimeError(f"WebKit parity process exited with code {code}")
    return code
