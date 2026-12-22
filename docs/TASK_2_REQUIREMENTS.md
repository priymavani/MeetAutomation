# Monthly events
Open Monthly events from the sidebar and create a month-specific workspace. Set the date, activity instructions, survey URLs and optional meeting record in Overview. Upload each brief, screenshot or form PDF in Requirements and select its purpose. Review the extracted pages, inferred field sources and choices against the original documents. Approval creates a schema version for each form.

December's configurable fixture is in fixtures/monthly/december.json. To import the five supplied files, run node scripts/import-december.js with the two screenshot paths followed by the pre-survey, feedback and nomination PDF paths. Repeated uploads of the same contents reuse storage. The importer leaves the requirements in draft for review.
