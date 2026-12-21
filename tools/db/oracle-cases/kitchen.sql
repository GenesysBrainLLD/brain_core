CREATE TABLE "oracle_kitchen"."ks_parent" (
    "id" integer NOT NULL,
    "code" text NOT NULL,
    "label" varchar(20) DEFAULT 'x',
    "payload" text,
    CONSTRAINT "ks_parent_pk" PRIMARY KEY ("id"),
    CONSTRAINT "ks_parent_code_unique" UNIQUE ("code")
);
ALTER TABLE "oracle_kitchen"."ks_parent" ENABLE ROW LEVEL SECURITY;

CREATE TABLE "oracle_kitchen"."ks_child" (
    "id" integer NOT NULL,
    "parent_id" integer,
    "parent_code" text,
    "note" text DEFAULT 'n/a',
    "amount" numeric(10,2) NOT NULL DEFAULT 1.50,
    "tags" text[] DEFAULT '{}'::text[],
    CONSTRAINT "ks_child_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ks_child_pair_uq" UNIQUE NULLS NOT DISTINCT ("parent_id", "note"),
    CONSTRAINT "ks_child_amount_chk" CHECK (amount >= 0)
);
CREATE INDEX "ks_child_note_idx" ON "oracle_kitchen"."ks_child" ("note");
CREATE INDEX "ks_child_code_idx" ON "oracle_kitchen"."ks_child" ("parent_code" text_pattern_ops DESC NULLS LAST);
CREATE INDEX "ks_child_lower_idx" ON "oracle_kitchen"."ks_child" (lower(note));
CREATE UNIQUE INDEX "ks_child_amount_uq" ON "oracle_kitchen"."ks_child" ("amount") WHERE amount > 100;

CREATE TABLE "oracle_kitchen"."ks_pair" (
    "a" integer NOT NULL,
    "b" integer NOT NULL,
    CONSTRAINT "ks_pair_pk" PRIMARY KEY ("a", "b")
);

CREATE TABLE "oracle_kitchen"."ks_ref" (
    "a" integer NOT NULL,
    "b" integer,
    "doc" jsonb
);
CREATE INDEX "ks_ref_doc_gin" ON "oracle_kitchen"."ks_ref" USING gin ("doc");
CREATE INDEX "ks_ref_a_idx" ON "oracle_kitchen"."ks_ref" ("a");

CREATE TABLE "oracle_kitchen"."ks_flat" (
    "k" text NOT NULL,
    "j" text NOT NULL,
    CONSTRAINT "ks_flat_pk" PRIMARY KEY ("k", "j")
);

CREATE TABLE "oracle_kitchen"."ks_lex" (
    "k" text NOT NULL,
    "j" text NOT NULL,
    CONSTRAINT "ks_lex_pk" PRIMARY KEY ("k", "j")
) PARTITION BY LIST (k);

CREATE TABLE "oracle_kitchen"."ks_gen" (
    "a" text NOT NULL,
    "g" text NOT NULL GENERATED ALWAYS AS (md5(a)) STORED
);

ALTER TABLE "oracle_kitchen"."ks_child" ADD CONSTRAINT "ks_child_parent_id_ks_parent_id_fk"
    FOREIGN KEY ("parent_id") REFERENCES "oracle_kitchen"."ks_parent" ("id") ON DELETE SET NULL;
ALTER TABLE "oracle_kitchen"."ks_child" ADD CONSTRAINT "ks_child_code_fk"
    FOREIGN KEY ("parent_code") REFERENCES "oracle_kitchen"."ks_parent" ("code") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "oracle_kitchen"."ks_ref" ADD CONSTRAINT "ks_ref_pair_fk"
    FOREIGN KEY ("a", "b") REFERENCES "oracle_kitchen"."ks_pair" ("a", "b") ON DELETE SET NULL ("b");
