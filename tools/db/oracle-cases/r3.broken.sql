CREATE TABLE "oracle_r3_broken"."oracle_case" (
    "value" text,
    CONSTRAINT "case_check" CHECK (value <> '')
);




