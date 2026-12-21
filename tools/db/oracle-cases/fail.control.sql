CREATE TABLE "oracle_fail_control"."oracle_case" (
    "value" text,
    CONSTRAINT "oracle_case_gt_chk" CHECK (value > '1'),
    CONSTRAINT "oracle_case_lt_chk" CHECK (value < '2')
);
