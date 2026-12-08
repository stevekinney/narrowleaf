#!/usr/bin/env bash
# Prints the current local date and time with its offset, such as
# 2026-12-08T14:05:00-08:00, for the created and modified properties.
set -euo pipefail
date +%Y-%m-%dT%H:%M:%S%z | sed -E 's/([+-][0-9]{2})([0-9]{2})$/\1:\2/'
