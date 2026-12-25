// SPDX-License-Identifier: Apache-2.0
/** User guide content segment, localized for the English interface. */
import type { GuideManualSection } from "../../../features/user-guide/guideManualTypes";

export const GUIDE_MANUAL_PART_A: GuideManualSection[] = [
  {
    id: "profile",
    label: "Complete Profile",
    groups: [
      {
        label: "Complete Profile",
        title: "Complete Your Personal Profile",
        intro:
          "Start by entering your contact information and one recent experience. You can also import an existing resume and then review the content.",
        action: "Open My Personal Profile",
        rows: [
          ["Profile", "Enter details", "Enter details manually, or import a PDF or Word resume."],
          [
            "Edit",
            "Review experience",
            "Check start and end dates, responsibilities, and achievements, and fill in anything missing.",
          ],
          [
            "SafetyCertificate",
            "Confirm achievements",
            "Verify work achievements and data in the Fact Ledger.",
          ],
        ],
        items: [
          [
            "How do I import an existing resume?",
            "You can paste text, add screenshots, or upload PDF or Word (DOCX) files. Text in documents is extracted on this device. When recognizing scanned files, the original is sent to the selected recognition provider. Review the recognition result before saving.",
          ],
          [
            "What information can I fill in?",
            "There are 13 sections in total, including basic information, education, work, projects, skills, certificates, and research achievements. Start with the content relevant to the target role.",
          ],
          [
            'What is the "Current Plan" used for?',
            'The plan determines which information is used when creating a resume, generating a resume, and filling out online applications. Select sections in "Manage Plans"; basic information is always retained.',
          ],
          [
            "How do I hide or restore a section?",
            'After hiding, the section is removed from the current plan, but the original information is retained. You can restore it in "Hidden Sections". New plans show only basic information by default.',
          ],
          [
            "How can I view the content available to fill in?",
            'After entering edit mode, all visible content in the current plan is expanded. To hide an item, open "Field Settings" in its section.',
          ],
          [
            "Which resumes are affected by hiding information?",
            'Information hidden in "Field Settings" is excluded from AI generation and export; click "Show Again" to restore it. Hiding content in the Resume Builder affects only the resume currently being edited.',
          ],
          [
            "How do I add an item?",
            'In "Field Settings", add single-line text, multi-line text, or a date. If you select "Materials Only", the content can be used for AI generation and online application forms, but the item will not appear directly on the resume.',
          ],
          [
            "How many times should I enter the same experience?",
            "Choose the section that best matches the experience and enter it only once. If you need help deciding, see the help notes on the information page.",
          ],
          [
            "Where do I enter training experience?",
            'You can add custom fields under Projects or Education, or create a new "Training & Courses" section.',
          ],
          [
            "Where is my old data after upgrading to 2.0?",
            "During the upgrade, 1.0 data is stored in the local legacy-archive folder. Version 2.0 starts with a new empty data library.",
          ],
          [
            'What is the "Fact Ledger" for?',
            "It is used to record the work you actually did and the results you achieved. For example, note the modules you were responsible for, completion dates, and verifiable data, making it easier to write your resume and prepare for interviews.",
          ],
          [
            "How do I add a fact record?",
            'Open "Fact Ledger", click "Generate from Materials", and review each draft one by one, or manually create an entry.',
          ],
          [
            "Which records are used to generate my resume?",
            'In the Fact Ledger, only entries marked "Confirmed" are used to generate your resume. Before confirming, check the responsibilities, results, and numbers.',
          ],
          [
            "How can I practice answering follow-up questions about projects?",
            'In "Fact Ledger", click "Start Deep Dive" and practice answering what you did, how you did it, and what the results were, based on confirmed experience.',
          ],
          [
            "How do I view results after practicing?",
            'Each experience will indicate its verification status. When finished, check the "Pre-Interview Action Checklist" and select the questions you need to practice again.',
          ],
          [
            'Why does export show "To Be Completed"?',
            'Please fill in the content at the marked places first. If it is only for your own review, you can select "Export Draft Anyway".',
          ],
          [
            "What is the difference between Resume Materials and Application Materials?",
            "Resume creation uses only Resume Materials. When filling out an application, content from both is merged. You can add documents, family information, and other details in Application Materials; attachments must be uploaded manually.",
          ],
          [
            "How do I change my photo?",
            'Open "Photo Library" to select, change, or remove a photo. The currently selected profile photo is stored on this device and is not sent to the model when generating a resume.',
          ],
          [
            "How do I collapse content I am not using temporarily?",
            'Click a section title to expand or collapse it. You can also select "Expand All" or "Collapse All" at the top of the page. Sections expand automatically when you enter edit mode.',
          ],
          [
            "Will choosing a career scenario change my existing resume?",
            'Choosing a scenario such as career change or research application only adjusts suggestions in the current window. To use it for resume generation, you must separately turn on "Use for This Generation".',
          ],
          [
            "How do I change the order of sections?",
            "Drag the sort button next to a section. After saving, resume generation will also use this order. Custom sections are placed last by default.",
          ],
        ],
      },
    ],
  },
  {
    id: "jobs",
    label: "Find Jobs",
    groups: [
      {
        label: "Find Jobs",
        title: "Find and save jobs",
        intro:
          "Save jobs you're interested in to Job Marketplace so you can refer to the requirements when writing your resume.",
        action: "Open Job Marketplace",
        rows: [
          [
            "FileAdd",
            "Add a job",
            "Paste job posting information, a job link, or upload a job document.",
          ],
          [
            "FileSearch",
            "Verify details",
            "Check the company, job title, location, and requirements before saving.",
          ],
          [
            "Star",
            "Compare jobs",
            "Select multiple jobs to compare requirements with your experience.",
          ],
        ],
        items: [
          [
            "How do I add a job?",
            "You can enter it manually, paste a job posting or screenshot, or upload a PDF or Word (DOCX) job document. You can add up to 4 at a time.",
          ],
          [
            "How do I batch import jobs?",
            "Click “Import CSV”. You can select up to 10 files at a time, totaling 2,000 rows. You can also paste a table directly. When importing via a link, preview first and then confirm; up to 10 pages will be read.",
          ],
          [
            "Do I still need to save after recognition?",
            "Yes. Please verify the company, position, location, and job requirements, then click “Save”. The notes will record the information source.",
          ],
          [
            "How can I tell how the job information was recognized?",
            "Below the result, it will indicate whether AI or on-device recognition was used. If AI is temporarily unavailable, the system will switch to on-device recognition and explain why.",
          ],
          [
            "Where should I put jobs I'm not sure about yet?",
            "Save them to “Candidate Jobs” first. Once confirmed, click “Import to Jobs”; you can also ask the Career Assistant to help import them.",
          ],
          [
            "How do I search for jobs automatically?",
            "In “Auto Collect” under “Application Board”, enter keywords and a city, then click “Start Collection”. The search will continue after you switch pages, and you'll receive a notification when it's complete.",
          ],
          [
            "Why does it say the city cannot be recognized?",
            "Please re-enter the city name exactly as it appears on the job site. If it cannot be matched, the system will prompt you to revise it.",
          ],
          [
            "How do I filter by salary, education, and work experience?",
            "Open “Filter by Job Site Criteria” and select conditions such as salary, experience, education, and industry. The available options depend on what the job site currently provides.",
          ],
          [
            "Where are the jobs I found saved?",
            "They are first saved in Shortlisted Jobs. Select the positions you are interested in, then click Import Selected Jobs to view them in Job Marketplace.",
          ],
          [
            "How can I view previous search results?",
            "Open Collection Records to view the criteria used each time and the jobs found. When searching again, you can select the previous criteria from Historical Criteria.",
          ],
          [
            "What should I do if no jobs are found?",
            "If the search results are empty, try broadening the criteria. If the page prompts you to log in, verify, or indicates a read failure, follow the prompt and try again.",
          ],
          [
            "Why does it say the recruitment website may have been redesigned?",
            "This message appears when job details cannot be read for several consecutive times. First open the original webpage and confirm whether the job information can be viewed normally.",
          ],
          [
            "What is the difference between Job Requirement Interpretation and Match Analysis?",
            "Job Requirement Interpretation summarizes the recruitment requirements. Match Analysis also compares them with your profile and resume, identifying conditions you already meet and experience you need to add.",
          ],
          [
            "How can I compare multiple jobs?",
            "In Job Marketplace, click Select, choose 2 to 12 jobs, then click AI Compare and Select Jobs. You can view the results in Analysis Records.",
          ],
          [
            "Will match scores affect applications?",
            "Scores range from 0 to 100 and are for reference only. To see whether you can add a job to the Application Board, check the specific conditions in the job details.",
          ],
        ],
      },
    ],
  },
  {
    id: "resume",
    label: "Create Resume",
    groups: [
      {
        label: "Create Resume",
        title: "Create Resume",
        intro:
          "Create a general resume in Resume Center. If you have already selected a job, you can also generate a resume from the job details.",
        action: "Open Resume Center",
        rows: [
          [
            "FileAdd",
            "New Resume",
            'Click "New Resume" to start editing from your existing materials.',
          ],
          ["Edit", "Adjust Content", "Prioritize experience and achievements relevant to the job."],
          [
            "FileDone",
            "Preview and Export",
            'Switch to "Exact" preview, check pagination, and then export.',
          ],
        ],
        items: [
          [
            "Where should I start writing a resume?",
            'In Resume Center, click "New Resume" to edit manually, or click "Generate with AI" to create a general resume. To tailor the content to a specific job, start generating from the job details.',
          ],
          [
            'What is the difference between a standard resume and a "Long CV"?',
            'A standard resume can be 1 to 3 pages. If you need to list many research projects or achievements, you can select "Long CV" in "Document Mode"; it can be up to 10 pages.',
          ],
          [
            "How do I generate a resume for a career scenario?",
            'In the generation window, turn on "Career Scenario (for this generation)", then select a scenario such as career change or research application. It is off by default.',
          ],
          [
            "Will editing a general resume change my Personal Profile?",
            "When you create it, it is filled with the details from the current profile plan. After saving, only this resume is updated. If you switch profile plans later, existing resumes keep their original structure.",
          ],
          [
            "How do I add existing experience?",
            'Select an experience entry and click "Fill from My Profile" to fill in blank fields while keeping manually entered content. To add a new experience, select "Add from My Profile".',
          ],
          [
            "Where can I check generation progress?",
            "The generation window shows the current step and the number of words generated. When generation is complete, you can open the result directly.",
          ],
          [
            "Will generation continue after I close the window?",
            'After you close the generation window, the task continues in the background. Click "Background Tasks" at the top of the page to view progress. To end generation, click "Stop".',
          ],
          [
            "How do I adjust page count, font size, and font?",
            "Before generating, you can set the maximum page count, font size, and installed resume fonts. If the font size is smaller than 8 pixels, it may be difficult to read after printing. If you need Source Han Sans, you can download it first in Settings.",
          ],
          [
            "Why is the body text still in Chinese after switching languages?",
            '"Field Language" only changes section headings and item names. To translate body text, use "Bilingual Version".',
          ],
          [
            "How can I tell whether a page is too full?",
            'Check "Layout Diagnostics" above the preview. It shows page usage and adjustment suggestions; for multi-page resumes, it also indicates whether the last page has too much blank space.',
          ],
          [
            "What if the content exceeds the page limit or the last page is too empty?",
            'In the Workbench left column, open the "Page setup" group and click "Smart layout". When overflowing it tightens margins, section spacing, line spacing, and font size step by step and picks a fuller fitting option; when the last page is too empty it expands without exceeding the page limit. It writes only the current draft (use "Undo" to roll back); click "Save changes" to persist.',
          ],
          [
            "What if it still exceeds the page limit after automatic adjustment?",
            "When regular tightening cannot fit, a confirmation bar appears first; only after you confirm does extreme layout run (font from about 5px, line height down to 0.9). If it still overflows it tells you how many pages are missing; trim duplicate content or add pages.",
          ],
          [
            "How do I enter research achievements?",
            'Under "Academic Achievements," "Research Projects," or "Intellectual Property," enter the title, author order, publication status, link, and so on. Please distinguish between under-review and published achievements.',
          ],
          [
            "Where should I enter language test scores?",
            'Open "Language Skills" and enter the language, proficiency, certificate, score, and date obtained. In the preview, this content appears in a separate section.',
          ],
          [
            "How can I adjust the layout while keeping the font size?",
            'Under "Layout Diagnostics," set the font size, margins, and target page count, compare the recommended options, and then click "Apply This Option."',
          ],
          [
            "How do I streamline content?",
            "Review suggestions such as merging duplicate experiences and condensing bullet points. Compare the content before and after changes, then confirm and apply. You can undo after applying.",
          ],
          [
            "How do I verify facts in my resume?",
            "In “Source Check”, review the evidence for the content. If the original material has changed, you can select “Update from latest source”. AI rewriting preserves locked sentences, and you can still edit them manually.",
          ],
          [
            "How can I view what is sent to the model?",
            "In Settings, turn on “Preview Before Sending” to check the receiving service, materials, attachments, and body text. To view call counts, open “Model Usage”.",
          ],
          [
            "How do I reorder content or hide an experience entry?",
            "In “This Resume Structure”, drag sections or entries to reorder them. Hidden content is excluded from the exported file. To add content, expand the not-included list.",
          ],
          [
            "Another window has modified this resume. How do I keep my changes?",
            "First select “Compare Differences”. To keep both versions, select “Save a Copy”. To use the content from the other window, select “Use Latest”.",
          ],
          [
            "What should I check before exporting?",
            "In Workspace, click “Check” to review content, layout, links, and privacy handling results. After making changes, you can check again.",
          ],
          [
            "How do I crop the photo or turn on guides?",
            "In the preview toolbar, turn on guides or grayscale preview. Use “Photo Crop” to adjust the photo framing for this resume; you can restore the original image at any time.",
          ],
          [
            "How do I undo the last step?",
            "Open “History” to view the change record, then click “Undo” or “Restore”. You can also use Ctrl+Z to undo; on macOS, use ⌘+Z.",
          ],
          [
            "How do I change fonts, colors, and margins?",
            "In “Styles” on the left side of Workspace, adjust fonts, spacing, margins, and colors. In “Layout”, adjust the photo size, border, and position.",
          ],
          [
            "How do I change the layout of just one item?",
            "Right-click the item, select “Adjust Layout,” and change the color, line spacing, indentation, or alignment. Set font size and bold in “Styles” on the left.",
          ],
          [
            "How do I move the date next to the title?",
            "Drag the date to the title line, or choose a display position in the position list. Content you don’t need for now can be hidden, and the original value will be retained.",
          ],
          [
            "How do I start on a new page?",
            "In “Layout,” set “Start on New Page” for a section. For a single experience entry, set it in “This Resume’s Structure.” Switch to “Precise” preview to see the actual pagination.",
          ],
          [
            "How do I save frequently used phrases?",
            "Save frequently used sentences in “Saved phrases.” To use one, choose the entry in “Insert into,” then search by keyword or Job tag and insert it; insertion adds a new bullet at the chosen position.",
          ],
          [
            "How do I keep resume versions for different jobs?",
            "Save the current draft in “Versions” for easy comparison and restoration. When you need to adjust content and layout separately for different jobs, use “Job Variants.”",
          ],
          [
            "How do I translate the resume body?",
            "Open “Bilingual Version,” click “Generate Translation,” and compare each item before choosing the translation to use. Translations are saved separately, and the original draft is retained. Frequently used translations can be added to the “Glossary.”",
          ],
          [
            "How do I polish only one experience entry?",
            "In “Manual Adjustments,” select the text and right-click to choose “AI Polish.” Enter your revision instructions, preview the result, and click “Replace Selection.”",
          ],
          [
            "How do I get notified when generation is complete?",
            "A notification will pop up when the task is complete. You can turn off the notification sound in notification settings and open the result later from “Background Tasks.”",
          ],
          [
            "How do I rewrite experience for different purposes?",
            "Select the text, right-click, and choose “Writing Enhancement” to rewrite the experience as resume bullet points, interview answers, or English phrasing. To compare two resumes, use “Version Comparison.”",
          ],
          [
            "Will polishing send the entire resume?",
            "When you use “AI Polish,” only the selected text is sent. The original text changes only after you click “Replace Selection.”",
          ],
          [
            "How do I zoom in on the preview?",
            "Use the zoom buttons in the toolbar, or hold Ctrl and scroll the mouse wheel. On macOS, use the ⌘ key. To set the four page margins separately, open the Resume Builder.",
          ],
          [
            "What is the difference between “Draft” and “Precise” preview?",
            "“Draft” is suitable for viewing while you write. “Precise” shows the actual layout of the exported PDF. Before sending your resume, check pagination in “Precise.”",
          ],
          [
            "How do I check resume content?",
            "In “Quality Check,” click “Start Scan” to check for duplication, exaggerated statements, and recruitment system recognition issues. After you link a job, the recruitment requirements are automatically loaded for comparison.",
          ],
          [
            "How do I choose the right template?",
            "Click a thumbnail to view a larger image. In “Try & Compare,” use the same resume to compare the layout and page count of two templates.",
          ],
          [
            "Which formats can I export?",
            "PDF, Word, HTML, plain text, Markdown, and JSON are supported. Before applying, check the file format required by the employer.",
          ],
          [
            "How do I add a watermark or hide personal information?",
            "When exporting, you can hide information such as name, phone number, email, company, and school. Watermarks are supported only in PDF, Word, and HTML.",
          ],
          [
            "How do I export multiple formats at once?",
            'In the export window, select "Delivery Package" to pack multiple files into a ZIP. When you need only one file, select "Single File". Frequently used export settings can be saved.',
          ],
          [
            "How can I ask others to review my resume?",
            'Use "Offline Sharing Package" to generate a file with personal information hidden. You can choose read-only or allow comments. After receiving comments, view them one by one on the details page.',
          ],
          [
            "Why is the preview page count different from the exported page count?",
            'Pagination in the draft is an estimate. Switch to "Exact" to see the actual page count of the exported PDF.',
          ],
          [
            "How can I tell multiple similar resumes apart?",
            'In the resume list, right-click a resume and select "Edit Note" to indicate its purpose. You can also filter by associated job.',
          ],
          [
            "If the original resume has been deleted, can I still find the version I submitted?",
            'Search by title, company, or source in "Delivery Archive". Regenerated files may differ slightly from the original file sent at the time.',
          ],
          [
            "How do I manage resumes in bulk?",
            'In Resume Center, click "Bulk Select" and check the resumes you want to process. After confirming deletion, you can restore them from the Recycle Bin.',
          ],
          [
            "How do I import a resume created in another application?",
            'Open "External Resume" to import a file. Click an imported resume to preview the original; after checking the recognized text, view suggested edits.',
          ],
          [
            "How do I copy optimization suggestions?",
            'Click the copy button next to a suggestion, or click "Copy All" at the top of the page. The copied content includes the target job, suggestion, and reason.',
          ],
        ],
      },
    ],
  },
];
