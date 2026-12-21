-- core.lexical_query(lexical text) -> a question's words as the search hands them to BM25 (services/core/src/search/lexical.ts): the
-- english configuration's first written token of each lexeme, in order, so that a repeated word counts once, as pg_textsearch would not;
-- a compound whole, and no word that is one of its parts, which BM25 reads again in it (two compounds sharing a part count it twice).
-- Tokens, never lexemes, which the stemmer does not always read back. Copied into ddl.sql as it is; IMMUTABLE as to_tsvector is, so
-- that a custom plan folds it into the constant the ordered scan reads its limit with; the path pinned, as the other functions'.
CREATE OR REPLACE FUNCTION "core"."lexical_query"(lexical text)
RETURNS text
LANGUAGE sql
IMMUTABLE STRICT PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $lexical_query$
    WITH tokens AS (
        SELECT t.token, t.alias, t.lexemes[1] AS lexeme, pg_catalog.row_number() OVER () AS place
          FROM pg_catalog.ts_debug('english'::pg_catalog.regconfig, lexical) AS t
         WHERE pg_catalog.cardinality(t.lexemes) > 0
    )
    SELECT COALESCE(pg_catalog.string_agg(firsts.token, ' ' ORDER BY firsts.place), '')
      FROM (SELECT DISTINCT ON (tokens.lexeme) tokens.token, tokens.place FROM tokens
             WHERE tokens.alias NOT LIKE 'hword%part'
               AND (tokens.alias LIKE '%hword' OR tokens.lexeme NOT IN (SELECT parts.lexeme FROM tokens AS parts WHERE parts.alias LIKE 'hword%part'))
             ORDER BY tokens.lexeme, tokens.place) AS firsts
$lexical_query$;
