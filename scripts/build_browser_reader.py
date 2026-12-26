#!/usr/bin/env python3
"""Packs the file reader into public/reader/reader.zip, so the page can read files without a server (for example on Vercel).
Run it again after changing any of the reader's Python files: python3 scripts/build_browser_reader.py"""
import importlib.metadata
import os
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
TARGET = os.path.join(HERE, '..', 'public', 'reader', 'reader.zip')
OWN = ['parse_document.py', 'scan_reader.py', 'company_names.py', 'statement_figures.py']
LIBRARIES = ['pypdf', 'openpyxl', 'et_xmlfile']


def add(archive, name, data):
    # A fixed date keeps the file identical when nothing changed
    archive.writestr(zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0)), data, zipfile.ZIP_DEFLATED)


with zipfile.ZipFile(TARGET, 'w') as archive:
    for name in OWN:
        with open(os.path.join(HERE, name), 'rb') as f:
            add(archive, name, f.read())
    for library in LIBRARIES:
        for item in sorted(importlib.metadata.files(library), key=str):
            if str(item).startswith('..') or '__pycache__' in str(item) or not (str(item).endswith('.py') or 'licen' in str(item).lower()):
                continue
            add(archive, str(item), item.locate().read_bytes())
print(f'{os.path.normpath(TARGET)}: {os.path.getsize(TARGET) // 1024} KB')
