"""Run the packaged CLI on a private pseudo-terminal with synthetic inputs."""
import os
import pty
import select
import sys

pid, fd = pty.fork()
if not pid:
    os.execvp("docker", ["docker", "exec", "-it", sys.argv[1], "node", "dist/first-user.mjs"])

output = b""
try:
    for prompt, value in [("邮箱：", "first@example.com"), ("昵称：", "first"),
                          ("密码：", "Only-Synthetic-Password"), (None, None)]:
        while not prompt or prompt.encode() not in output:
            if not select.select([fd], [], [], 20)[0]:
                raise RuntimeError("timeout waiting for CLI")
            try:
                chunk = os.read(fd, 4096)
            except OSError:
                chunk = b""
            if not chunk:
                break
            output += chunk
        if prompt:
            assert prompt.encode() in output
            os.write(fd, value.encode() + b"\r")
finally:
    os.close(fd)
    status = os.waitpid(pid, 0)[1]
assert b"Only-Synthetic-Password" not in output
assert os.waitstatus_to_exitcode(status) == int(sys.argv[2])
