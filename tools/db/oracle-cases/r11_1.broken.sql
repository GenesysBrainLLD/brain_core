CREATE TABLE "oracle_r11_1_broken"."oracle_case" (
    "value" text NOT NULL,
    "note" text DEFAULT 'kept, kept',
    CONSTRAINT "oracle_case_value_chk" CHECK ("value" <> 'forbidden' AND value <> 'forbidden')
);

CREATE INDEX "oracle_case_key_idx" ON "oracle_r11_1_broken"."oracle_case" (("value" || '' || ''));
CREATE UNIQUE INDEX "oracle_case_value_uq" ON "oracle_r11_1_broken"."oracle_case" ("value") WHERE "value" <> 'twice' AND "value" <> 'twice';



