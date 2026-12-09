# Scrabble word lists (CSW / TWL)

These gzipped files are open English cores for fast offline checks.

- `csw.txt.gz` — labelled CSW (Collins-style); includes international spellings.
- `twl.txt.gz` — labelled TWL (NASPA-style); American spellings.

When a word is not in the local file, the API also checks the free online English
dictionary (dictionaryapi.dev) so common words are accepted without shipping a
full licensed lexicon. Set `SCRABBLE_ONLINE_DICTIONARY=0` to disable that.

Replace either file with a licensed tournament word list (one uppercase word per
line) to prefer official CSW or TWL. Restart the API after replacing files.
