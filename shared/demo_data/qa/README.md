# Synthetic reconciliation QA batch

Upload `invoices.json` and `bank.csv` together. The names, invoice IDs, and bank references are fictional.

| Invoice or transaction | Expected behavior |
| --- | --- |
| QA-001 | ₹1,180.01 settled exactly |
| QA-002 | Two receipts settle ₹2,360.00 together |
| QA-003 | ₹400.00 received and ₹780.00 remains open |
| QA-004 | ₹580.00 receipt and possible ₹10.00 TDS require review |
| QA-005 | ₹3,540.00 remains open |
| QA-T06 | ₹123.45 unallocated |
| QA-T07 and QA-T08 | Case-insensitive duplicate UTRs held without allocation |
