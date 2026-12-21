CREATE TABLE "oracle_r2_broken"."oracle_case" (
    "value" text,
    CONSTRAINT "case_check" CHECK (value <> '$1')
);




