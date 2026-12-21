CREATE TABLE "oracle_r11_1_declared"."oracle_case" (
    "value" text NOT NULL,
    "note" text DEFAULT ('"oracle_r11_1_declared"."oracle_case".kept, "oracle_case".kept'),
    CONSTRAINT "oracle_case_value_chk" CHECK ("value" <> '"oracle_r11_1_declared"."oracle_case".forbidden' AND value <> '"oracle_case".forbidden')
);

CREATE INDEX "oracle_case_key_idx" ON "oracle_r11_1_declared"."oracle_case" (("value" || '"oracle_r11_1_declared"."oracle_case".' || '"oracle_case".'));
CREATE UNIQUE INDEX "oracle_case_value_uq" ON "oracle_r11_1_declared"."oracle_case" ("value") WHERE "value" <> '"oracle_r11_1_declared"."oracle_case".twice' AND "value" <> '"oracle_case".twice';



