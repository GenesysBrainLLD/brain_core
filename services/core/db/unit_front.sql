-- core.unit_front(...) -> what holds of one unit at a day by the sources alone, no model called: a statement leaves the front only where a
-- source proves it no longer holds -- a later attested start of another value, an attested end, the same source's later word, a correction
-- or a replacement that names it --, closing another writer's only with the mandate; the rest stands beside, latest stated first. An item,
-- a statement and field, is one element of each array, in the order storeReads.ts's unitFront names, so that nothing here reads a table:
-- PL/pgSQL by position, of built-in types as the schema declares none of its own, its path pinned. Copied into ddl.sql byte for byte.
CREATE OR REPLACE FUNCTION "core"."unit_front"("statement" integer[], "stated" integer[], "field" text[], "value" text[], "wrong" text[],
    "kind" text[], "space" text[], "record" text[], "document" text[], "source" text[], "writer" text[],
    -- named and covered (those also of the item's type or Space): closing grants naming a writer, as many as there are. An array of arrays
    -- is rectangular, so an item's are one text, ids joined by a space, which no id holds ('grt_' and hex, by closing_grants_grant_id_chk),
    -- split where they are compared. replaced_mandated: whether the replacement has the mandate, as the read decides it once for every use.
    "named" text[], "covered" text[], "administered" boolean[], "day" date[], "attested" boolean[], "covers" daterange[], "period" daterange[],
    "list" text[], "occurs" date[], "replaced_by" text[], "replaced_because" text[], "replaced_day" date[], "replaced_writer" text[],
    "replaced_mandated" boolean[], "on_day" date, "held_from" date, "held_to" date, "each" boolean, "flow" boolean, "common_order" boolean,
    "referenced" boolean, "standings" boolean)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $unit_front$
DECLARE
    n integer := coalesce(cardinality(statement), 0);
    m integer := 0;
    i integer;
    j integer;
    g integer;
    a integer;
    b integer;
    k integer;
    l integer;
    nw integer := 0;
    tier3 constant text := '\[(?:AMOUNT|ADDRESS|DOB)_([0-9a-f]{16})_[1-9][0-9]{0,5}\]';
    cls text[] := '{}';
    h0 date[] := '{}';
    h1 date[] := '{}';
    lt date[] := '{}';
    sa date[] := '{}';
    oe date[] := '{}';
    p1 date[] := '{}';
    p2 date[] := '{}';
    ns text[] := '{}';
    isv boolean[] := '{}';
    gone boolean[] := '{}';
    cause text[] := '{}';
    by_doc text[] := '{}';
    by_rec text[] := '{}';
    by_day date[] := '{}';
    by_writer text[] := '{}';
    chal date[] := '{}';
    st_front boolean[] := '{}';
    st_planned boolean[] := '{}';
    st_gone boolean[] := '{}';
    st_live boolean[] := '{}';
    st_unplaced boolean[] := '{}';
    st_challenged boolean[] := '{}';
    st_item integer[] := '{}';
    st_from date[] := '{}';
    st_until date[] := '{}';
    st_by integer[] := '{}';
    w_spk date[] := '{}';
    -- A statement's own start, before a round's proofs move it; whether its replacement has the mandate, whether it is replaced as wrong
    -- with it, the replacing memory's statement of its field that takes its place -- the first that attests no start of its own, else the
    -- first --, and whether any of them states the value it names wrong; the statement whose value it proves -- itself, what takes its
    -- place, none for nothing --; the correction that finds it wrong; a correction whose named wrong value held nowhere.
    hs date[] := '{}';
    rm boolean[] := '{}';
    wr boolean[] := '{}';
    tk integer[] := '{}';
    rsw boolean[] := '{}';
    pv integer[] := '{}';
    cby integer[] := '{}';
    unpl boolean[] := '{}';
    -- A replacing memory's first statement of a field that attests no start of its own, and its first that does.
    tn integer;
    ta integer;
    -- A statement holding from the place of one its memory replaced as wrong, which a correction of it does not take; one holding a
    -- place that replacement gives it, whatever it was stated from.
    tkn boolean[] := '{}';
    rp boolean[] := '{}';
    -- What challenges a statement, the earliest: a statement of the field, or 0, its replacing memory; each value in front's first
    -- statement and each statement's value in front; what stands beside each statement, read with its standing.
    chb integer[] := '{}';
    hb integer;
    fv_item integer[];
    fk integer[] := '{}';
    st_beside jsonb[] := '{}';
    -- The statement whose later word closes it.
    p2w integer[] := '{}';
    -- Where a placed correction holds from, this round and the one before: its own proofs close it from there.
    cq date[] := '{}';
    cp date[] := '{}';
    lti date;
    nxt integer;
    rounds integer;
    turned boolean;
    -- The rings: whether a statement was found wrong by one itself found wrong, without which there is none; whether the round found one; the
    -- statement whose walk stepped on each; the ring each stands on, named by one of its statements.
    came boolean;
    ringed boolean;
    sn integer[] := '{}';
    rg integer[] := '{}';
    pns text;
    pcmp text;
    p2c date[] := '{}';
    -- The field's statements of each value a correction names wrong, gathered once a field: the values, and each one's run of wk_items.
    wk_value text[] := '{}';
    wk_from integer[] := '{}';
    wk_to integer[] := '{}';
    wk_items integer[] := '{}';
    nwk integer;
    nwi integer;
    wk integer;
    wq integer;
    wfirst integer;
    wlast integer;
    nd integer[] := '{}';
    inv integer[] := '{}';
    cov integer[] := '{}';
    ncov integer;
    se integer;
    we integer;
    pe integer;
    p integer;
    q integer;
    r integer;
    r2 integer;
    c integer;
    pass integer;
    ci integer;
    mid integer;
    lo_i integer;
    hi_i integer;
    slot integer;
    nsl integer;
    ncl integer;
    sl_source text[] := '{}';
    sl_fr1 date[] := '{}';
    sl_ns1 text[] := '{}';
    sl_cmp1 text[] := '{}';
    sl_fr2 date[] := '{}';
    sl_ns2 text[] := '{}';
    sl_cmp2 text[] := '{}';
    cl_slot integer[] := '{}';
    cl_fr date[] := '{}';
    cl_tt date[] := '{}';
    cl_ns text[] := '{}';
    cl_cmp text[] := '{}';
    -- The statements behind a source's two earliest words, and behind each of its closings.
    sl_by1 integer[] := '{}';
    sl_by2 integer[] := '{}';
    cl_by integer[] := '{}';
    cw integer;
    fv_stated integer[];
    fv_value text[];
    fv_ns text[];
    fv_day date[];
    fv_bound boolean[];
    fv_since date[];
    fv_late date[];
    fv_records jsonb[];
    fv_ends jsonb[] := '{}';
    nf integer;
    l_count integer[] := '{0,0,0,0,0,0,0}';
    l_day date[] := '{}';
    l_space text[] := '{}';
    l_record text[] := '{}';
    best date;
    bcause text;
    bj integer;
    ct date;
    fr date;
    lo date;
    hold date;
    rw text;
    rns text;
    -- A closing statement's own columns, read once for every statement it is compared with.
    c_wrong text;
    c_value text;
    c_writer text;
    c_admin boolean;
    c_named text[];
    placed boolean;
    seen boolean;
    not_compared boolean;
    attested_front boolean;
    last_close date;
    last_cause text;
    until date;
    fronts jsonb := '[]';
    vals jsonb;
    ends jsonb := '[]';
    ended_fields jsonb := '[]';
    ended_day date;
    -- The fields an end no proof orders against stands beside, the latest such end's day; the whole state's own; the earliest of the values
    -- in front's latest starts.
    undecided_fields jsonb := '[]';
    undecided_day date;
    bd date;
    wsb date;
    fm date;
    -- Those ends of a field, the whole state's first: how many are the whole state's, how many in all.
    be integer[] := '{}';
    nws integer;
    nbe integer;
    next_change date;
    held boolean := false;
    -- What held in the window asked, a statement each: its field, its value, the first and the last day of the window it held.
    win jsonb[] := '{}';
    in_from date;
    in_last date;
    standing jsonb[] := '{}';
    out jsonb;
    occ_most integer := 0;
    occ_total integer := 0;
    occ_run integer := 0;
    occ_day date;
    occ_ended boolean := false;
    occ_challenged boolean := false;
    occ_all boolean;
    occ_any boolean := false;
    occ_mand boolean;
    occ_again boolean;
    occ_status text;
    s_day date;
    s_space text;
    s_record text;
    t_day date;
    t_space text;
    t_record text;
BEGIN
    FOR i IN 1 .. n LOOP
        m := greatest(m, statement[i]);
        rm[i] := coalesce(replaced_mandated[i], false);
        wr[i] := rm[i] AND replaced_because[i] IS NOT DISTINCT FROM 'wrong';
        w_spk[i] := CASE WHEN replaced_because[i] = 'changed' AND rm[i] THEN replaced_day[i] ELSE 'infinity' END;
    END LOOP;
    FOR i IN 1 .. m LOOP
        st_front[i] := false; st_planned[i] := false; st_gone[i] := false; st_live[i] := false; st_unplaced[i] := false;
        st_challenged[i] := false; st_item[i] := NULL; st_from[i] := NULL; st_until[i] := NULL; st_by[i] := NULL; st_beside[i] := '[]';
    END LOOP;
    FOR i IN 1 .. n LOOP
        IF st_item[statement[i]] IS NULL THEN
            st_item[statement[i]] := i;
        END IF;
    END LOOP;

    IF each THEN
        -- An occurrence: its count and its day by its sources' lists, a range across sources unless a reference joins them; its status a
        -- state. A statement whose memory a mandated replacement finds wrong proves neither: it stands corrected, and its list counts none,
        -- though it is still one of the statements whose replacements by the day read end the occurrence.
        FOR i IN 1 .. n LOOP
            IF kind[i] IN ('ends', 'proposes') THEN
                CONTINUE;
            END IF;
            occ_any := true;
            IF wr[i] THEN
                CONTINUE;
            END IF;
            occ_total := occ_total + 1;
            IF i > 1 AND kind[i - 1] NOT IN ('ends', 'proposes') AND document[i - 1] IS NOT DISTINCT FROM document[i]
                AND list[i - 1] IS NOT DISTINCT FROM list[i] THEN
                occ_run := occ_run + 1;
            ELSE
                occ_run := 1;
            END IF;
            occ_most := greatest(occ_most, occ_run);
            IF occurs[i] IS NOT NULL AND (occ_day IS NULL OR occurs[i] < occ_day) THEN
                occ_day := occurs[i];
            END IF;
        END LOOP;
        -- An end ends it where its day is attested or its own, with the mandate over every statement standing at the day read, which one its
        -- mandated replacement takes past by then does not; none does that is bound or wrong, that its own such replacement as changed takes
        -- past by its day, or after whose day a statement standing at the day read and attested by it says it again.
        FOR i IN 1 .. n LOOP
            ct := coalesce(lower(period[i]), day[i]);
            IF kind[i] <> 'ends' OR wr[i] OR (period[i] IS NULL AND NOT attested[i]) OR ct > on_day OR ct >= w_spk[i] THEN
                CONTINUE;
            END IF;
            occ_all := true; occ_again := false;
            c_writer := writer[i]; c_admin := administered[i]; c_named := string_to_array(named[i], ' ');
            FOR j IN 1 .. n LOOP
                IF kind[j] IN ('ends', 'proposes') OR wr[j] OR w_spk[j] <= on_day THEN
                    CONTINUE;
                END IF;
                IF NOT (c_writer = writer[j] OR c_admin OR common_order OR coalesce(c_named && string_to_array(covered[j], ' '), false)) THEN
                    occ_all := false;
                END IF;
                IF (period[j] IS NOT NULL OR attested[j]) AND coalesce(lower(period[j]), day[j]) > ct AND coalesce(lower(period[j]), day[j]) <= on_day THEN
                    occ_again := true;
                END IF;
            END LOOP;
            IF occ_again THEN
                CONTINUE;
            END IF;
            IF occ_all THEN occ_ended := true; ELSE occ_challenged := true; END IF;
        END LOOP;
        occ_all := occ_any;
        occ_mand := true;
        FOR i IN 1 .. n LOOP
            IF kind[i] IN ('ends', 'proposes') THEN
                CONTINUE;
            END IF;
            IF replaced_by[i] IS NULL OR replaced_day[i] > on_day THEN
                occ_all := false;
            ELSIF NOT rm[i] THEN
                occ_mand := false;
            END IF;
        END LOOP;
        IF occ_all THEN
            IF occ_mand THEN occ_ended := true; ELSE occ_challenged := true; END IF;
        END IF;
        occ_status := CASE WHEN occ_ended THEN 'ended' WHEN occ_day IS NULL THEN 'undated' WHEN occ_day > on_day THEN 'planned' ELSE 'held' END;
        -- A statement its mandated replacement takes past by the day read stands behind as a state's does, closed by the replacing memory:
        -- corrected, never held, where replaced as wrong; else earlier, held until that memory's day.
        FOR i IN 1 .. n LOOP
            IF kind[i] IN ('ends', 'proposes') THEN
                CONTINUE;
            END IF;
            IF wr[i] OR w_spk[i] <= on_day THEN
                by_doc[i] := replaced_by[i]; by_rec[i] := NULL; by_day[i] := replaced_day[i]; by_writer[i] := replaced_writer[i];
                st_by[statement[i]] := i;
                IF wr[i] THEN
                    st_gone[statement[i]] := true;
                ELSE
                    st_live[statement[i]] := true; st_until[statement[i]] := w_spk[i];
                END IF;
                CONTINUE;
            END IF;
            st_live[statement[i]] := true;
            st_front[statement[i]] := NOT occ_ended;
            st_challenged[statement[i]] := occ_challenged AND NOT occ_ended;
        END LOOP;
        held := held_from IS NOT NULL AND occ_day IS NOT NULL AND occ_day >= held_from AND occ_day < held_to AND NOT occ_ended;
        out := jsonb_build_object('occurrence', jsonb_build_object('status', occ_status, 'day', occ_day, 'least', occ_most,
            'most', CASE WHEN referenced THEN occ_most ELSE occ_total END, 'challenged', occ_challenged, 'stated', occ_total),
            'next_change', CASE WHEN NOT occ_ended AND occ_day > on_day THEN occ_day END);
    ELSE
        -- Each item's time: its own period from its start; a change or an end on its attested day; a plain statement somewhere within
        -- the period its document covers; else a claim on its stated day; a day known only by its receipt, a window that starts nowhere.
        FOR i IN 1 .. n LOOP
            IF field[i] IS NULL THEN
                nw := i;
            END IF;
            p1[i] := NULL; p2[i] := NULL;
            isv[i] := kind[i] IN ('states', 'changes') AND value[i] IS NOT NULL AND field[i] IS NOT NULL;
            IF period[i] IS NOT NULL THEN
                cls[i] := 'att';
                h0[i] := coalesce(lower(period[i]), '-infinity');
                sa[i] := lower(period[i]);
                oe[i] := upper(period[i]);
                lt[i] := CASE WHEN upper(period[i]) IS NOT NULL THEN upper(period[i]) - 1 ELSE coalesce(lower(period[i]), '-infinity') END;
            ELSIF kind[i] IN ('changes', 'ends') AND attested[i] THEN
                cls[i] := 'att'; h0[i] := day[i]; sa[i] := day[i]; oe[i] := NULL; lt[i] := day[i];
            ELSIF kind[i] IN ('changes', 'ends') THEN
                cls[i] := 'bound'; h0[i] := '-infinity'; sa[i] := NULL; oe[i] := NULL; lt[i] := day[i];
            ELSIF covers[i] IS NOT NULL THEN
                cls[i] := 'covered'; h0[i] := lower(covers[i]); sa[i] := NULL; oe[i] := NULL; p1[i] := lower(covers[i]);
                p2[i] := upper(covers[i]); lt[i] := upper(covers[i]) - 1;
            ELSIF attested[i] THEN
                cls[i] := 'claim'; h0[i] := day[i]; sa[i] := NULL; oe[i] := NULL; lt[i] := day[i];
            ELSE
                cls[i] := 'bound'; h0[i] := '-infinity'; sa[i] := NULL; oe[i] := NULL; lt[i] := day[i];
            END IF;
            -- A value is compared as stored, its letters' case and its spaces kept: where a field's type makes two spellings one value, its
            -- writer writes the one (records.ts); a free text's two spellings may be two values. A Tier 3 value is compared only with one of
            -- its own write: its namespace, '' for none, '*' for two writes' in one value.
            rw := coalesce(value[i], wrong[i]);
            rns := CASE WHEN rw IS NULL THEN NULL ELSE substring(rw FROM tier3) END;
            ns[i] := CASE WHEN rns IS NULL THEN '' WHEN regexp_replace(rw, '\[(?:AMOUNT|ADDRESS|DOB)_' || rns || '_', '', 'g') ~ tier3 THEN '*' ELSE rns END;
            pv[i] := CASE WHEN NOT wr[i] THEN i END;
            hs[i] := h0[i];
        END LOOP;
        wsb := NULL; nws := 0;
        FOR i IN 1 .. nw LOOP
            IF cls[i] = 'bound' AND pv[i] = i AND lt[i] <= on_day THEN
                wsb := greatest(wsb, lt[i]);
                nws := nws + 1; be[nws] := i;
            END IF;
        END LOOP;
        -- The whole state's ends come first, their attested starts first among them, in time order: a search's prefix.
        we := 0;
        WHILE we < nw AND sa[we + 1] IS NOT NULL LOOP
            we := we + 1;
        END LOOP;

        g := nw + 1;
        WHILE g <= n LOOP
            a := g;
            b := g;
            WHILE b < n AND field[b + 1] = field[a] LOOP
                b := b + 1;
            END LOOP;
            g := b + 1;
            -- A field's attested starts come first, in time order; past each, the next start of another value or an end.
            se := a - 1;
            WHILE se < b AND sa[se + 1] IS NOT NULL LOOP
                se := se + 1;
            END LOOP;
            ncov := 0;
            FOR i IN a .. b LOOP
                inv[stated[i]] := i;
                IF isv[i] AND cls[i] = 'covered' THEN
                    ncov := ncov + 1; cov[ncov] := i;
                END IF;
                tk[i] := NULL; rsw[i] := false; cby[i] := NULL; cq[i] := NULL; cp[i] := NULL;
                IF wr[i] THEN
                    tn := NULL; ta := NULL;
                    FOR j IN a .. b LOOP
                        IF (isv[j] OR (kind[j] = 'corrects' AND value[j] IS NOT NULL)) AND document[j] = replaced_by[i] THEN
                            IF cls[j] = 'att' THEN
                                ta := coalesce(ta, j);
                            ELSE
                                tn := coalesce(tn, j);
                            END IF;
                            IF value[j] = wrong[i] THEN
                                rsw[i] := true;
                            END IF;
                        END IF;
                    END LOOP;
                    tk[i] := coalesce(tn, ta);
                END IF;
            END LOOP;

            -- In rounds, the proofs, then the corrections. A statement replaced as wrong proves the replacing memory's statement of its field,
            -- one a round finds corrected the right value that takes its place, either with none in its place nothing; a correction proves
            -- nothing. What a corrected statement closes stays closed but where the right value is the value it closed, so that the second
            -- round turns nothing as a rule; where a correction naming only a wrong value opens what another then finds, or two turn each
            -- other's finds, the rounds go on, as many as the field's statements at most.
            rounds := 0; nwk := 0; nwi := 0; rg := '{}'; came := false;
            LOOP
                -- What takes a gone statement's place can lead back to it: a correction replaced as wrong finds wrong for its place-taker, whatever
                -- was found of that one before. Such a ring proves nothing: its statements find each other wrong no more, in this round read again or
                -- in one after it, and what the ring alone closed stands beside the rest, as statements that contradict each other do. Each ring
                -- joins two statements at least that none had joined, so the rounds read again are fewer than the field's statements. It is looked
                -- for from each statement that proves a value and, once the field holds one, from the corrections too: so a ring that corrections
                -- alone make, which the place of no other statement leads into, is left closed only where the field holds no other.
                ringed := false;
                IF came THEN
                    sn := '{}';
                    FOR i IN a .. b LOOP
                        nxt := CASE WHEN kind[i] = 'corrects' AND rg = '{}' THEN NULL WHEN wr[i] THEN tk[i] ELSE i END;
                        WHILE nxt IS NOT NULL AND sn[nxt] IS NULL LOOP
                            sn[nxt] := i;
                            nxt := cby[nxt];
                        END LOOP;
                        IF sn[nxt] = i THEN
                            ringed := true;
                            j := nxt;
                            LOOP
                                k := rg[j];
                                IF k IS NULL THEN
                                    rg[j] := nxt;
                                ELSIF k <> nxt THEN
                                    FOR c IN a .. b LOOP
                                        IF rg[c] = k THEN rg[c] := nxt; END IF;
                                    END LOOP;
                                END IF;
                                j := cby[j];
                                EXIT WHEN j = nxt;
                            END LOOP;
                        END IF;
                    END LOOP;
                END IF;
                IF NOT ringed THEN
                    turned := false;
                    FOR i IN a .. b LOOP
                        -- What takes a gone statement's place, followed past each correction of the place-taker in turn to the one that holds, none
                        -- where that one states no value or attests its own start, which proves its value from there alone. The walk ends, since a
                        -- ring it could enter was found above; a place-taker is never itself replaced as wrong, as that replacement, with the
                        -- mandate the read decides once, undoes the one it holds the place by.
                        nxt := CASE WHEN kind[i] = 'corrects' THEN NULL WHEN wr[i] THEN tk[i] WHEN cby[i] IS NOT NULL THEN cby[i] WHEN kind[i] = 'ends' OR isv[i] THEN i END;
                        WHILE cby[nxt] IS NOT NULL LOOP
                            nxt := cby[nxt];
                        END LOOP;
                        IF nxt <> i AND (value[nxt] IS NULL OR cls[nxt] = 'att') THEN
                            nxt := NULL;
                        END IF;
                        IF nxt IS DISTINCT FROM pv[i] OR cq[i] IS DISTINCT FROM cp[i] THEN
                            pv[i] := nxt; cp[i] := cq[i]; turned := true;
                        END IF;
                    END LOOP;
                    EXIT WHEN rounds > 0 AND (NOT turned OR rounds >= b - a + 1);
                    rounds := rounds + 1;
                END IF;
                came := false;
                FOR i IN a .. b LOOP
                    h0[i] := hs[i]; h1[i] := 'infinity'; gone[i] := false; cause[i] := NULL; chal[i] := NULL; p2c[i] := NULL; p2w[i] := NULL; cby[i] := NULL; cq[i] := NULL; tkn[i] := false;
                    rp[i] := false; chb[i] := NULL;
                    by_doc[i] := NULL; by_rec[i] := NULL; by_day[i] := NULL; by_writer[i] := NULL; unpl[i] := false;
                    IF kind[i] = 'corrects' THEN
                        isv[i] := false;
                    END IF;
                END LOOP;
                -- Past each attested start, the next proving another value, or an end: what a start proves can change a round.
                FOR p IN REVERSE se .. a LOOP
                    IF p = se OR pv[p] IS NULL OR pv[p + 1] IS NULL OR kind[pv[p]] = 'ends' OR kind[pv[p + 1]] = 'ends'
                        OR NOT (ns[pv[p]] = ns[pv[p + 1]] AND ns[pv[p]] <> '*' AND value[pv[p]] = value[pv[p + 1]]) THEN
                        nd[p] := p + 1;
                    ELSE
                        nd[p] := nd[p + 1];
                    END IF;
                END LOOP;

                -- A plain statement of a period holds from a dated change to its value inside the period, where one exists.
                FOR c IN 1 .. ncov LOOP
                    i := cov[c];
                    lo := NULL;
                    FOR j IN a .. se LOOP
                        IF pv[j] IS NOT NULL AND kind[pv[j]] <> 'ends' AND sa[j] >= p1[i] AND sa[j] < p2[i] AND ns[pv[j]] = ns[i] AND ns[i] <> '*'
                            AND value[pv[j]] = value[i] THEN
                            lo := sa[j];
                            EXIT;
                        END IF;
                    END LOOP;
                    IF lo IS NOT NULL THEN
                        h0[i] := lo;
                    END IF;
                END LOOP;

                -- The same source's later word, by one pass in the order of statement: for a source in its own words, the two earliest
                -- times its later words speak of, of two values; a word of one memory is none of another of the same memory.
                nsl := 0; ncl := 0;
                r := 1;
                WHILE r <= b - a + 1 LOOP
                    r2 := r;
                    WHILE r2 < b - a + 1 AND document[inv[r2 + 1]] IS NOT DISTINCT FROM document[inv[r]] LOOP
                        r2 := r2 + 1;
                    END LOOP;
                    FOR q IN r .. r2 LOOP
                        i := inv[q];
                        IF NOT (isv[i] OR (kind[i] = 'corrects' AND value[i] IS NOT NULL)) OR source[i] IS NOT DISTINCT FROM document[i] THEN
                            CONTINUE;
                        END IF;
                        slot := NULL;
                        FOR c IN 1 .. nsl LOOP
                            IF sl_source[c] = source[i] THEN slot := c; EXIT; END IF;
                        END LOOP;
                        IF slot IS NULL THEN
                            CONTINUE;
                        END IF;
                        IF sl_fr1[slot] IS NULL THEN
                            ct := NULL; cw := NULL;
                        ELSIF NOT (sl_ns1[slot] = ns[i] AND ns[i] <> '*' AND sl_cmp1[slot] = value[i]) THEN
                            ct := sl_fr1[slot]; cw := sl_by1[slot];
                        ELSE
                            ct := sl_fr2[slot]; cw := sl_by2[slot];
                        END IF;
                        FOR c IN 1 .. ncl LOOP
                            IF cl_slot[c] = slot AND cl_tt[c] > h0[i] AND NOT (cl_ns[c] = ns[i] AND ns[i] <> '*' AND cl_cmp[c] = value[i])
                                AND (ct IS NULL OR cl_fr[c] < ct) THEN
                                ct := cl_fr[c]; cw := cl_by[c];
                            END IF;
                        END LOOP;
                        IF ct IS NOT NULL THEN
                            p2c[i] := greatest(ct, h0[i]); p2w[i] := cw;
                        END IF;
                    END LOOP;
                    FOR q IN r .. r2 LOOP
                        i := inv[q];
                        fr := CASE WHEN period[i] IS NOT NULL THEN coalesce(lower(period[i]), '-infinity') ELSE day[i] END;
                        IF NOT isv[i] OR pv[i] IS NULL OR source[i] IS NOT DISTINCT FROM document[i] OR fr >= w_spk[i] THEN
                            CONTINUE;
                        END IF;
                        slot := NULL;
                        FOR c IN 1 .. nsl LOOP
                            IF sl_source[c] = source[i] THEN slot := c; EXIT; END IF;
                        END LOOP;
                        IF slot IS NULL THEN
                            nsl := nsl + 1; slot := nsl; sl_source[slot] := source[i];
                            sl_fr1[slot] := NULL; sl_ns1[slot] := NULL; sl_cmp1[slot] := NULL; sl_fr2[slot] := NULL; sl_ns2[slot] := NULL; sl_cmp2[slot] := NULL;
                            sl_by1[slot] := NULL; sl_by2[slot] := NULL;
                        END IF;
                        pns := ns[pv[i]]; pcmp := value[pv[i]];
                        IF oe[i] IS NOT NULL THEN
                            ncl := ncl + 1; cl_slot[ncl] := slot; cl_fr[ncl] := fr; cl_tt[ncl] := oe[i]; cl_ns[ncl] := pns; cl_cmp[ncl] := pcmp; cl_by[ncl] := i;
                        ELSIF sl_fr1[slot] IS NULL THEN
                            sl_fr1[slot] := fr; sl_ns1[slot] := pns; sl_cmp1[slot] := pcmp; sl_by1[slot] := i;
                        ELSIF sl_ns1[slot] = pns AND pns <> '*' AND sl_cmp1[slot] = pcmp THEN
                            IF fr < sl_fr1[slot] THEN
                                sl_fr1[slot] := fr; sl_by1[slot] := i;
                            END IF;
                        ELSIF fr < sl_fr1[slot] THEN
                            sl_fr2[slot] := sl_fr1[slot]; sl_ns2[slot] := sl_ns1[slot]; sl_cmp2[slot] := sl_cmp1[slot]; sl_by2[slot] := sl_by1[slot];
                            sl_fr1[slot] := fr; sl_ns1[slot] := pns; sl_cmp1[slot] := pcmp; sl_by1[slot] := i;
                        ELSIF sl_fr2[slot] IS NULL OR fr < sl_fr2[slot] THEN
                            sl_fr2[slot] := fr; sl_ns2[slot] := pns; sl_cmp2[slot] := pcmp; sl_by2[slot] := i;
                        END IF;
                    END LOOP;
                    r := r2 + 1;
                END LOOP;

                -- What closes each value, a correction's own among them: the earliest proof whose writer may close it; one that may not
                -- stands beside it as a challenge.
                FOR i IN a .. b LOOP
                    IF NOT isv[i] AND NOT (kind[i] = 'corrects' AND value[i] IS NOT NULL) THEN
                        CONTINUE;
                    END IF;
                    best := 'infinity'; bcause := NULL; bj := NULL; hold := NULL; hb := NULL; lti := coalesce(cp[i], lt[i]);
                    IF oe[i] IS NOT NULL THEN
                        best := oe[i]; bcause := 'end'; bj := i;
                    END IF;
                    -- The field's later attested starts of another value and its ends, then the whole state's ends: the first by a binary search.
                    FOR pass IN 1 .. 2 LOOP
                        IF pass = 1 THEN lo_i := a; hi_i := se + 1; ELSE lo_i := 1; hi_i := we + 1; END IF;
                        pe := hi_i - 1;
                        WHILE lo_i < hi_i LOOP
                            mid := (lo_i + hi_i) / 2;
                            IF sa[mid] > lti THEN hi_i := mid; ELSE lo_i := mid + 1; END IF;
                        END LOOP;
                        p := lo_i;
                        WHILE p <= pe AND sa[p] < best LOOP
                            IF p = i OR pv[p] IS NULL OR sa[p] >= w_spk[p] THEN
                                p := p + 1;
                                CONTINUE;
                            END IF;
                            IF kind[pv[p]] <> 'ends' AND ns[pv[p]] = ns[i] AND ns[i] <> '*' AND value[pv[p]] = value[i] THEN
                                p := nd[p];
                                CONTINUE;
                            END IF;
                            IF writer[p] = writer[i] OR administered[p] OR common_order
                                OR coalesce(string_to_array(named[p], ' ') && string_to_array(covered[i], ' '), false) THEN
                                best := sa[p]; bcause := CASE WHEN kind[pv[p]] = 'ends' THEN 'end' ELSE 'start' END; bj := p;
                                EXIT;
                            END IF;
                            IF hold IS NULL OR sa[p] < hold THEN
                                hold := sa[p]; hb := p;
                            END IF;
                            p := p + 1;
                        END LOOP;
                    END LOOP;
                    -- A period of another value passed, for a value attested before it began.
                    FOR c IN 1 .. ncov LOOP
                        j := cov[c];
                        IF j <> i AND pv[j] IS NOT NULL AND lti < p1[j] AND p2[j] < least(best, w_spk[j])
                            AND NOT (ns[i] = ns[pv[j]] AND ns[i] <> '*' AND value[i] = value[pv[j]]) THEN
                            IF writer[j] = writer[i] OR administered[j] OR common_order
                                OR coalesce(string_to_array(named[j], ' ') && string_to_array(covered[i], ' '), false) THEN
                                best := p2[j]; bcause := 'start'; bj := j;
                            ELSIF hold IS NULL OR p2[j] < hold THEN
                                hold := p2[j]; hb := j;
                            END IF;
                        END IF;
                    END LOOP;
                    IF p2c[i] IS NOT NULL AND p2c[i] < best THEN
                        best := p2c[i]; bcause := 'start'; bj := p2w[i];
                    END IF;
                    IF replaced_because[i] = 'changed' THEN
                        IF rm[i] THEN
                            IF replaced_day[i] < best THEN
                                best := replaced_day[i]; bcause := 'replaced'; bj := NULL;
                            END IF;
                        ELSIF hold IS NULL OR replaced_day[i] < hold THEN
                            hold := replaced_day[i]; hb := 0;
                        END IF;
                    END IF;
                    h1[i] := best; cause[i] := bcause;
                    IF bcause = 'replaced' THEN
                        by_doc[i] := replaced_by[i]; by_rec[i] := NULL; by_day[i] := replaced_day[i]; by_writer[i] := replaced_writer[i];
                    ELSIF bj IS NOT NULL AND bj <> i THEN
                        by_doc[i] := document[bj]; by_rec[i] := record[bj]; by_day[i] := best; by_writer[i] := writer[bj];
                    END IF;
                    IF hold IS NOT NULL AND hold < best THEN
                        chal[i] := hold; chb[i] := hb;
                    END IF;
                END LOOP;

                -- A memory replaced as wrong never held, a correction's right value among its statements: the replacing memory's statements
                -- of the unit take its place, a correction's right value among them, which holds it whatever wrong value it names; each holds
                -- from the replaced one's start, but one that attests its own start, which holds from there.
                FOR i IN a .. b LOOP
                    IF NOT isv[i] AND NOT (kind[i] = 'corrects' AND value[i] IS NOT NULL) THEN
                        CONTINUE;
                    END IF;
                    IF replaced_because[i] IS DISTINCT FROM 'wrong' THEN
                        CONTINUE;
                    END IF;
                    IF wr[i] THEN
                        gone[i] := true;
                        by_doc[i] := replaced_by[i]; by_rec[i] := NULL; by_day[i] := replaced_day[i]; by_writer[i] := replaced_writer[i];
                        FOR j IN a .. b LOOP
                            IF (isv[j] OR (kind[j] = 'corrects' AND value[j] IS NOT NULL)) AND document[j] = replaced_by[i] THEN
                                rp[j] := true;
                                IF h0[i] < h0[j] AND cls[j] <> 'att' THEN
                                    h0[j] := h0[i]; tkn[j] := true;
                                END IF;
                            END IF;
                        END LOOP;
                    ELSIF chal[i] IS NULL THEN
                        chal[i] := replaced_day[i]; chb[i] := 0;
                    END IF;
                END LOOP;

                -- Corrections, oldest first, of what was stated before each or beside it, against the times their own statements do not close: the wrong value
                -- one names, else the values it can compare that differ from its right one, where they hold at its time, or a named value's latest
                -- stretch before it. What it corrects never held, and its right value takes the place; a named wrong value held nowhere, unplaced,
                -- but where its memory's replacement placed it. One replaced as wrong corrects the wrong value it names for its place-taker, with
                -- that one's mandate, unless its replacing memory states that value in the field; one that names none corrects nothing.
                FOR q IN REVERSE b - a + 1 .. 1 LOOP
                    i := inv[q];
                    IF kind[i] <> 'corrects' THEN
                        CONTINUE;
                    END IF;
                    ci := i;
                    IF wr[i] THEN
                        isv[i] := value[i] IS NOT NULL;
                        ci := tk[i];
                        IF ci IS NULL OR wrong[i] IS NULL OR rsw[i] THEN
                            CONTINUE;
                        END IF;
                    END IF;
                    c_wrong := wrong[i]; c_value := value[ci]; c_writer := writer[ci]; c_admin := administered[ci]; c_named := string_to_array(named[ci], ' ');
                    ct := CASE WHEN cls[i] = 'att' THEN hs[i] ELSE day[i] END;
                    lo := 'infinity'; placed := false; seen := false; last_close := NULL;
                    IF c_wrong IS NOT NULL THEN
                        rns := coalesce(substring(c_wrong FROM tier3), '');
                        wk := NULL;
                        FOR c IN 1 .. nwk LOOP
                            IF wk_value[c] = rns || ' ' || c_wrong THEN
                                wk := c;
                                EXIT;
                            END IF;
                        END LOOP;
                        IF wk IS NULL THEN
                            nwk := nwk + 1; wk := nwk; wk_value[wk] := rns || ' ' || c_wrong; wk_from[wk] := nwi + 1;
                            FOR j IN a .. b LOOP
                                IF ns[j] = rns AND value[j] = c_wrong THEN
                                    nwi := nwi + 1; wk_items[nwi] := j;
                                END IF;
                            END LOOP;
                            wk_to[wk] := nwi;
                        END IF;
                        FOR wq IN wk_from[wk] .. wk_to[wk] LOOP
                            j := wk_items[wq];
                            IF isv[j] AND NOT gone[j] AND (stated[j] > stated[i] OR document[j] = document[i]) THEN
                                IF flow OR (h0[j] <= ct AND ct < h1[j]) THEN
                                    seen := true;
                                ELSIF h1[j] <= ct AND h0[j] < h1[j] AND (last_close IS NULL OR h1[j] > last_close) THEN
                                    last_close := h1[j];
                                END IF;
                            END IF;
                        END LOOP;
                        IF NOT seen AND last_close IS NULL THEN
                            IF ci = i AND NOT rp[i] THEN
                                unpl[i] := true;
                            ELSIF ci = i THEN
                                isv[i] := c_value IS NOT NULL;
                            END IF;
                            CONTINUE;
                        END IF;
                    END IF;
                    wfirst := CASE WHEN c_wrong IS NULL THEN a ELSE wk_from[wk] END; wlast := CASE WHEN c_wrong IS NULL THEN b ELSE wk_to[wk] END;
                    FOR wq IN wfirst .. wlast LOOP
                        j := CASE WHEN c_wrong IS NULL THEN wq ELSE wk_items[wq] END;
                        IF NOT isv[j] OR gone[j] OR (stated[j] < stated[i] AND document[j] IS DISTINCT FROM document[i]) THEN
                            CONTINUE;
                        END IF;
                        IF c_wrong IS NOT NULL THEN
                            IF NOT (CASE WHEN seen THEN flow OR (h0[j] <= ct AND ct < h1[j]) ELSE h1[j] = last_close AND h0[j] < h1[j] END) THEN
                                CONTINUE;
                            END IF;
                        ELSIF c_value IS NULL OR NOT (ns[j] = ns[ci] AND ns[ci] <> '*' AND value[j] <> value[ci] AND (flow OR (h0[j] <= ct AND ct < h1[j]))) THEN
                            CONTINUE;
                        END IF;
                        IF rg[j] = rg[ci] THEN
                            CONTINUE;
                        ELSIF writer[j] = c_writer OR c_admin OR common_order OR coalesce(c_named && string_to_array(covered[j], ' '), false) THEN
                            gone[j] := true; placed := true; lo := least(lo, CASE WHEN tkn[j] THEN hs[j] ELSE h0[j] END); cby[j] := ci;
                            came := came OR cby[ci] IS NOT NULL;
                            by_doc[j] := document[ci]; by_rec[j] := record[ci]; by_day[j] := day[ci]; by_writer[j] := c_writer;
                        ELSIF chal[j] IS NULL THEN
                            chal[j] := day[ci]; chb[j] := ci;
                        END IF;
                    END LOOP;
                    IF ci <> i THEN
                        IF placed AND cls[ci] <> 'att' THEN
                            h0[ci] := least(h0[ci], lo); cq[ci] := h0[ci];
                        END IF;
                    ELSIF c_value IS NOT NULL THEN
                        isv[i] := true;
                        IF placed AND cls[i] <> 'att' THEN
                            h0[i] := CASE WHEN rp[i] THEN least(h0[i], lo) ELSE lo END; cq[i] := h0[i];
                        END IF;
                    END IF;
                END LOOP;
            END LOOP;
            FOR i IN a .. b LOOP
                IF unpl[i] THEN
                    st_unplaced[statement[i]] := true;
                END IF;
            END LOOP;

            -- The front at the day, latest stated first, each value once with every record that states it; what stands behind it.
            fv_value := '{}'; fv_ns := '{}'; fv_day := '{}'; fv_bound := '{}'; fv_since := '{}'; fv_late := '{}'; fv_records := '{}'; fv_stated := '{}';
            fv_item := '{}';
            FOR i IN a .. b LOOP
                fk[i] := NULL;
            END LOOP;
            nf := 0; not_compared := false; attested_front := false; last_close := NULL; last_cause := NULL; until := NULL;
            FOR q IN 1 .. b - a + 1 LOOP
                i := inv[q];
                IF NOT isv[i] THEN
                    CONTINUE;
                END IF;
                IF gone[i] THEN
                    st_gone[statement[i]] := true;
                    IF st_by[statement[i]] IS NULL THEN st_by[statement[i]] := i; END IF;
                    CONTINUE;
                END IF;
                st_live[statement[i]] := true;
                IF st_from[statement[i]] IS NULL OR h0[i] < st_from[statement[i]] THEN
                    st_from[statement[i]] := h0[i];
                END IF;
                IF st_until[statement[i]] IS NULL OR h1[i] >= st_until[statement[i]] THEN
                    st_until[statement[i]] := h1[i]; st_by[statement[i]] := i;
                END IF;
                IF h0[i] > on_day AND h0[i] < h1[i] THEN
                    st_planned[statement[i]] := true;
                    next_change := least(next_change, h0[i]);
                END IF;
                IF h1[i] > on_day AND h1[i] < 'infinity' AND h0[i] < h1[i] THEN
                    next_change := least(next_change, h1[i]);
                END IF;
                IF cls[i] = 'covered' AND p2[i] > on_day AND h0[i] < h1[i] THEN
                    next_change := least(next_change, p2[i]);
                END IF;
                -- A value held in the window is one a statement held on a day of it, as that day's front holds it: those days kept, the first
                -- and the last, a statement known by its receipt held from that day on.
                IF held_from IS NOT NULL THEN
                    in_from := greatest(h0[i], CASE WHEN cls[i] = 'bound' THEN lt[i] END, held_from);
                    in_last := least(h1[i], held_to) - 1;
                    IF in_from <= in_last THEN
                        held := true;
                        win := array_append(win, jsonb_build_array(field[a], value[i], in_from, in_last));
                    END IF;
                END IF;
                IF h1[i] <= on_day AND h0[i] < h1[i] AND (last_close IS NULL OR h1[i] > last_close) THEN
                    last_close := h1[i]; last_cause := cause[i];
                END IF;
                IF NOT (h0[i] <= on_day AND on_day < h1[i]) THEN
                    CONTINUE;
                END IF;
                st_front[statement[i]] := true;
                IF chal[i] IS NOT NULL AND chal[i] <= on_day THEN
                    st_challenged[statement[i]] := true;
                END IF;
                IF cls[i] <> 'bound' THEN
                    attested_front := true;
                END IF;
                IF cls[i] = 'covered' AND on_day >= p2[i] AND (until IS NULL OR p2[i] > until) THEN
                    until := p2[i];
                END IF;
                k := NULL;
                FOR j IN 1 .. nf LOOP
                    IF fv_ns[j] = ns[i] AND ns[i] <> '*' AND fv_value[j] = value[i] THEN
                        k := j;
                        EXIT;
                    END IF;
                END LOOP;
                IF k IS NULL THEN
                    FOR j IN 1 .. nf LOOP
                        IF NOT (fv_ns[j] = ns[i] AND ns[i] <> '*') THEN
                            not_compared := true;
                        END IF;
                    END LOOP;
                    nf := nf + 1;
                    fv_value[nf] := value[i]; fv_ns[nf] := ns[i]; fv_day[nf] := day[i]; fv_bound[nf] := NOT attested[i];
                    fv_since[nf] := h0[i]; fv_late[nf] := h0[i]; fv_records[nf] := jsonb_build_array(jsonb_build_array(space[i], record[i]));
                    fv_item[nf] := i; fk[i] := nf;
                ELSE
                    fk[i] := k;
                    fv_records[k] := fv_records[k] || jsonb_build_array(jsonb_build_array(space[i], record[i]));
                    fv_since[k] := least(fv_since[k], h0[i]); fv_late[k] := greatest(fv_late[k], h0[i]);
                END IF;
            END LOOP;
            -- An end whose day is a bound stands beside the values in front, undecided, unless each has a start in front attested after that
            -- day: a start orders the end before it, a day it shares orders neither. Such ends kept, the whole state's, then the field's.
            IF nf > 0 THEN
                bd := wsb; nbe := nws;
                FOR j IN a .. b LOOP
                    IF kind[j] = 'ends' AND cls[j] = 'bound' AND pv[j] = j AND lt[j] <= on_day THEN
                        bd := greatest(bd, lt[j]);
                        nbe := nbe + 1; be[nbe] := j;
                    END IF;
                END LOOP;
                fm := 'infinity';
                FOR j IN 1 .. nf LOOP
                    fm := least(fm, fv_late[j]);
                END LOOP;
                IF bd >= fm THEN
                    undecided_fields := undecided_fields || to_jsonb(field[a]);
                    undecided_day := greatest(undecided_day, bd);
                END IF;
            END IF;
            -- Beside each statement in front: the field's other values in front, undecided or, of two writes' Tier 3 values, not compared;
            -- what challenges it, which challenges it in turn; and each end kept that no start of its value in front orders, undecided:
            -- [why, field, value -- none of an end --, Space, record, document, day, writer].
            IF standings THEN
                FOR k IN 1 .. nf LOOP
                    fv_ends[k] := '[]';
                    FOR c IN 1 .. nbe LOOP
                        IF fv_late[k] <= lt[be[c]] THEN
                            fv_ends[k] := fv_ends[k] || jsonb_build_array(jsonb_build_array('undecided', field[a], NULL, space[be[c]], record[be[c]],
                                document[be[c]], day[be[c]], writer[be[c]]));
                        END IF;
                    END LOOP;
                END LOOP;
                FOR i IN a .. b LOOP
                    IF fk[i] IS NULL THEN
                        CONTINUE;
                    END IF;
                    FOR j IN 1 .. nf LOOP
                        IF j <> fk[i] THEN
                            k := fv_item[j];
                            st_beside[statement[i]] := st_beside[statement[i]] || jsonb_build_array(jsonb_build_array(
                                CASE WHEN fv_ns[j] = ns[i] AND ns[i] <> '*' THEN 'undecided' ELSE 'not_compared' END, field[a], fv_value[j], space[k], record[k],
                                document[k], fv_day[j], writer[k]));
                        END IF;
                    END LOOP;
                    IF chal[i] IS NOT NULL AND chal[i] <= on_day AND chb[i] IS NOT NULL THEN
                        k := chb[i];
                        st_beside[statement[i]] := st_beside[statement[i]] || jsonb_build_array(CASE WHEN k = 0
                            THEN jsonb_build_array('challenged', field[a], NULL, NULL, NULL, replaced_by[i], chal[i], replaced_writer[i])
                            ELSE jsonb_build_array('challenged', field[a], CASE WHEN kind[k] IN ('ends', 'corrects') OR pv[k] IS NULL THEN value[k] ELSE value[pv[k]] END,
                                space[k], record[k], document[k], chal[i], writer[k]) END);
                        IF k > 0 THEN
                            st_beside[statement[k]] := st_beside[statement[k]] || jsonb_build_array(jsonb_build_array('challenges', field[a], value[i], space[i],
                                record[i], document[i], day[i], writer[i]));
                        END IF;
                    END IF;
                    st_beside[statement[i]] := st_beside[statement[i]] || fv_ends[fk[i]];
                END LOOP;
            END IF;
            IF NOT attested_front AND last_cause IN ('end', 'replaced') THEN
                ended_fields := ended_fields || to_jsonb(field[a]);
                ended_day := greatest(ended_day, last_close);
            END IF;
            IF nf > 0 THEN
                vals := '[]';
                FOR j IN 1 .. nf LOOP
                    vals := vals || jsonb_build_array(jsonb_build_object('value', fv_value[j], 'day', fv_day[j], 'bound', fv_bound[j],
                        'records', fv_records[j]));
                END LOOP;
                fronts := fronts || jsonb_build_array(jsonb_build_object('field', field[a], 'values', vals,
                    'not_compared', not_compared, 'since', CASE WHEN fv_since[1] > '-infinity' THEN fv_since[1] END, 'attested_until', until));
            END IF;
        END LOOP;
        -- What ended, each kind of end with its fields and its latest day: the ends a proof orders, then those standing beside the front.
        IF jsonb_array_length(ended_fields) > 0 THEN
            ends := jsonb_build_array(jsonb_build_object('fields', ended_fields, 'day', ended_day));
        END IF;
        IF jsonb_array_length(undecided_fields) > 0 THEN
            ends := ends || jsonb_build_array(jsonb_build_object('fields', undecided_fields, 'day', undecided_day, 'undecided', true));
        END IF;
        out := jsonb_build_object('front', fronts, 'ended', CASE WHEN jsonb_array_length(ends) > 0 THEN ends END, 'next_change', next_change);
        IF held_from IS NOT NULL THEN
            out := out || jsonb_build_object('window', to_jsonb(win));
        END IF;
    END IF;

    -- Each statement's standing, and the lists behind the front, counted, each with its newest three.
    FOR i IN 1 .. m LOOP
        IF st_item[i] IS NULL THEN
            CONTINUE;
        END IF;
        j := st_item[i];
        rw := CASE
            WHEN kind[j] = 'proposes' THEN 'proposed'
            WHEN st_unplaced[i] THEN 'unplaced'
            WHEN st_front[i] AND st_challenged[i] THEN 'challenged'
            WHEN st_front[i] THEN 'front'
            WHEN st_planned[i] THEN 'planned'
            WHEN st_gone[i] AND NOT st_live[i] THEN 'corrected'
            WHEN NOT st_live[i] THEN 'proof'
            ELSE 'earlier' END;
        l := CASE rw WHEN 'challenged' THEN 1 WHEN 'earlier' THEN 2 WHEN 'corrected' THEN 3 WHEN 'proposed' THEN 4 WHEN 'planned' THEN 5
            WHEN 'unplaced' THEN 6 WHEN 'front' THEN CASE WHEN each THEN 7 END END;
        IF l IS NOT NULL THEN
            l_count[l] := l_count[l] + 1;
            s_day := day[j]; s_space := space[j]; s_record := record[j];
            FOR k IN (l - 1) * 3 + 1 .. (l - 1) * 3 + 3 LOOP
                IF l_record[k] IS NULL THEN
                    l_day[k] := s_day; l_space[k] := s_space; l_record[k] := s_record;
                    EXIT;
                END IF;
                IF s_day > l_day[k] OR (s_day = l_day[k] AND s_record < l_record[k]) OR (l_day[k] IS NULL AND s_day IS NOT NULL) THEN
                    t_day := l_day[k]; t_space := l_space[k]; t_record := l_record[k];
                    l_day[k] := s_day; l_space[k] := s_space; l_record[k] := s_record;
                    s_day := t_day; s_space := t_space; s_record := t_record;
                END IF;
            END LOOP;
        END IF;
        IF standings THEN
            standing := array_append(standing, jsonb_build_array(space[j], record[j], rw, CASE WHEN st_from[i] > '-infinity' THEN st_from[i] END,
                CASE WHEN st_until[i] < 'infinity' THEN st_until[i] END, by_doc[st_by[i]], by_rec[st_by[i]], by_day[st_by[i]], by_writer[st_by[i]], st_beside[i]));
        END IF;
    END LOOP;
    FOR l IN 1 .. CASE WHEN each THEN 7 ELSE 6 END LOOP
        vals := '[]';
        FOR k IN (l - 1) * 3 + 1 .. (l - 1) * 3 + 3 LOOP
            IF l_record[k] IS NOT NULL THEN
                vals := vals || jsonb_build_array(jsonb_build_array(l_space[k], l_record[k]));
            END IF;
        END LOOP;
        out := out || jsonb_build_object((ARRAY['challenged', 'earlier', 'corrected', 'proposed', 'planned', 'unplaced', 'stating'])[l],
            jsonb_build_object('count', l_count[l], 'newest', vals));
    END LOOP;
    out := out || jsonb_build_object('sources', (SELECT count(DISTINCT source[st_item[s.i]]) FROM generate_series(1, m) AS s(i) WHERE st_front[s.i]), 'held', held);
    IF standings THEN
        out := out || jsonb_build_object('standings', to_jsonb(standing));
    END IF;
    RETURN out;
END
$unit_front$;
-- core.replacements_held(jsonb) -> the replacements that hold over a read's documents: of the bound replacements a reader may read, each
-- {by, of, because, day, writer, mandated}, those whose replacing memory no mandated replacement of it as wrong undoes,
-- at every level, an undo of an undo restoring the first; one a replaced document, one with the mandate before one without, then one as
-- wrong before one as changed, the earlier first. A bound replacement names the version it read, so none holds in a cycle: the rounds end
-- by the chain's length.
CREATE OR REPLACE FUNCTION "core"."replacements_held"("edges" jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $replacements_held$
DECLARE
    n integer := coalesce(jsonb_array_length(edges), 0);
    e jsonb;
    wronged boolean[] := '{}';
    next_wronged boolean[] := '{}';
    holds boolean;
    em boolean;
    jm boolean;
    best integer[] := '{}';
    out jsonb := '[]';
    i integer;
    j integer;
    round integer;
BEGIN
    FOR i IN 1 .. n LOOP
        wronged[i] := false;
    END LOOP;
    -- A document's replacer is undone where an unundone replacement of it as wrong stands with its writer's or the project's mandate.
    FOR round IN 1 .. n + 1 LOOP
        FOR i IN 1 .. n LOOP
            next_wronged[i] := false;
            FOR j IN 1 .. n LOOP
                IF (edges -> (j - 1) ->> 'of') = (edges -> (i - 1) ->> 'by') AND (edges -> (j - 1) ->> 'because') = 'wrong' AND NOT wronged[j]
                    AND coalesce((edges -> (j - 1) ->> 'mandated')::boolean, false) THEN
                    next_wronged[i] := true;
                END IF;
            END LOOP;
        END LOOP;
        EXIT WHEN next_wronged = wronged;
        wronged := next_wronged;
    END LOOP;
    FOR i IN 1 .. n LOOP
        IF wronged[i] THEN
            CONTINUE;
        END IF;
        e := edges -> (i - 1);
        em := coalesce((e ->> 'mandated')::boolean, false);
        holds := true;
        FOR j IN 1 .. n LOOP
            jm := coalesce((edges -> (j - 1) ->> 'mandated')::boolean, false);
            IF j <> i AND NOT wronged[j] AND (edges -> (j - 1) ->> 'of') = (e ->> 'of') AND ((jm AND NOT em) OR (jm = em AND (
                ((edges -> (j - 1) ->> 'because') = 'wrong' AND (e ->> 'because') <> 'wrong')
                OR ((edges -> (j - 1) ->> 'because') = (e ->> 'because') AND ((edges -> (j - 1) ->> 'day') < (e ->> 'day')
                    OR ((edges -> (j - 1) ->> 'day') = (e ->> 'day') AND (edges -> (j - 1) ->> 'by') < (e ->> 'by'))))))) THEN
                holds := false;
            END IF;
        END LOOP;
        IF holds THEN
            out := out || jsonb_build_array(jsonb_build_object('of_document', e ->> 'of', 'by_document', e ->> 'by', 'because', e ->> 'because',
                'day', e -> 'day', 'writer', e -> 'writer', 'mandated', e -> 'mandated'));
        END IF;
    END LOOP;
    RETURN out;
END
$replacements_held$;
