#!/usr/bin/env bash
# Prints what it sees of a host secret, of a variable the host adds, and of PATH.
echo "secret: ${HOST_JOBS_TEST_SECRET:-unset}"
echo "extra: ${HOST_JOBS_TEST_EXTRA:-unset}"
echo "home: ${HOME:+set}"
