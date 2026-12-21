CREATE TABLE "oracle_r11_1_control"."oracle_case" (
    "value" text NOT NULL,
    "note" text DEFAULT '"elsewhere"."other".kept, "elsewhere".kept',
    CONSTRAINT "oracle_case_value_chk" CHECK ("value" <> '"elsewhere"."other".forbidden' AND value <> '"elsewhere".forbidden')
);

CREATE INDEX "oracle_case_key_idx" ON "oracle_r11_1_control"."oracle_case" (("value" || '"elsewhere"."other".' || '"elsewhere".'));
CREATE UNIQUE INDEX "oracle_case_value_uq" ON "oracle_r11_1_control"."oracle_case" ("value") WHERE "value" <> '"elsewhere"."other".twice' AND "value" <> '"elsewhere".twice';



