// SPDX-License-Identifier: Apache-2.0
/** User guide content segment, localized for the English interface. */
import type { GuideManualSection } from "../../../features/user-guide/guideManualTypes";

export const GUIDE_MANUAL_PART_B: GuideManualSection[] = [
  {
    id: "apply",
    label: "Applications & Online Forms",
    groups: [
      {
        label: "Applications & Online Forms",
        title: "Applications & Online Forms",
        intro:
          "To apply to selected jobs, check them first. If none are checked, clicking “Start Applying” will apply to all jobs in the queue in order.",
        action: "Open Application Board",
        rows: [
          ["FileSearch", "Review Job", "Check the company, job, resume version, and greeting."],
          [
            "Send",
            "Start Applying",
            "Click “Start Applying” and view results in the “Application Tracker.”",
          ],
          [
            "Form",
            "Official Website Application",
            "Use “Online Form Filling” to complete options and attachments, then submit on the official website.",
          ],
        ],
        items: [
          [
            "Will joining the Application Board send my resume?",
            'After joining, jobs will first enter the pending application list. Select the jobs you want to apply to for this round, then click "Start Applying." If none are selected, the system will apply to the entire queue in order and follow the application limit you have set.',
          ],
          [
            "Why can't some jobs be added to the Application Board?",
            'Please make sure the job link from the job site has been filled in. Jobs marked "Insufficient Evidence" or "To Be Confirmed" must be confirmed one by one. Jobs marked "Genuine Gap" will show "Do Not Apply."',
          ],
          [
            "Where do I sign in to job websites?",
            'On the Application Board, launch the dedicated browser and sign in by following the job website\'s prompts. After returning to the Application Board, click "Refresh Status" to check the login and browser status.',
          ],
          [
            "How do I choose a browser?",
            'In "Application Settings", select Chrome, Edge, or a custom path. After specifying a browser, make sure it is installed on this machine.',
          ],
          [
            "Why did the other party receive two greeting messages?",
            "On first contact, the Job Marketplace may send a default greeting first, and Resume Center then sends the content you filled in. The first message can be modified in the Job Marketplace settings.",
          ],
          [
            "Can I switch pages during the application process?",
            "Yes. The Application Board shows the progress of each job, and you can pause, resume, or stop. If failures occur consecutively, the system will automatically stop and indicate the reason.",
          ],
          [
            "How do I limit the number of applications?",
            'In "Application Settings", set per-batch and daily limits. The daily limit only counts jobs you successfully applied to. You can also limit each company to one job per batch.',
          ],
          [
            "How do I view the reason an application failed?",
            'In "Application Tracker", expand the corresponding batch and click "Details". After resolving login, verification, or network issues, you can retry that job individually.',
          ],
          [
            "Does deleting an application record affect statistics?",
            "Records moved to the Recycle Bin are excluded from statistics and the daily application count. You can restore them from the Recycle Bin if needed.",
          ],
          [
            "How do I fill out an application form on a company's official website?",
            "In “Online Application Form,” open the application page, read the form, verify the information, and fill it in. Please return to the webpage to check it, and finally click Submit yourself.",
          ],
          [
            "What does the floating button on the webpage do?",
            "Click to toggle real-time form filling; double-click to open the menu. Select 'Auto-fill Current Page' to fill multiple fields at once; press and hold the button to drag it.",
          ],
          [
            "How do I save answers I frequently fill in?",
            "Select 'Remember This', verify the name, and save it to Online Application Materials. If an item with the same name already exists, the original value will be updated.",
          ],
          [
            "How should I fill in multiple internship or project experiences?",
            "The system matches the first, second, and other experience entries in the order they appear on the webpage. If the content is incorrect, you can manually select the corresponding information.",
          ],
          [
            "Do online applications and job submissions use the same browser window?",
            "Both use the same browser but open in separate windows. After changing browser settings, restart the browser. Smart form filling can be disabled separately on each online application page.",
          ],
          [
            "Which fields need to be filled in manually?",
            "By default, only text boxes are filled, and existing entries are preserved. Please handle dropdown options, dates, passwords, verification codes, and attachments manually. Review the results, then submit the application yourself.",
          ],
          [
            'What does "Relaxed Mode" fill in?',
            'When enabled, it may try to select dropdown options or match input fields based on nearby text. Please verify the results, especially anything marked "Needs Confirmation". Declarations, dates, and attachments must be handled manually.',
          ],
          [
            "What should I do if some fields weren’t filled in?",
            "First check the form-filling results and complete the fields that require manual selection. If you need to troubleshoot, click “Export Page Diagnostics.” The diagnostic file does not contain form content or passwords.",
          ],
          [
            "Where can I view form-filling records?",
            "“Fill Records” saves the fill time, page, content, and results on this device. You can continue after switching pages or closing the browser. Clicking “End This Fill” will clear this draft.",
          ],
        ],
      },
    ],
  },
  {
    id: "progress-mail",
    label: "Progress & Job Mail",
    groups: [
      {
        label: "Application Tracker",
        title: "Track application progress",
        intro:
          "Positions you successfully apply to through the Application Board are recorded automatically. After you receive a written test or interview notification, you can update progress here.",
        action: "Open Application Tracker",
        rows: [
          ["Search", "Find positions", "Search application records by company or position."],
          [
            "Schedule",
            "Update progress",
            "Import a recruiting notification, review the changes, and confirm.",
          ],
          [
            "Bell",
            "Set reminders",
            "Set reminders for written tests, interviews, and reply deadlines.",
          ],
        ],
        items: [
          [
            "Do I need to manually log applications after applying?",
            "Jobs successfully applied to through the Application Board automatically appear in the “Application Tracker”.",
          ],
          [
            "How do I update progress from notifications?",
            "Paste a recruiting email, text message, or in-app notification, or add a screenshot, PDF, or Word (DOCX) file.",
          ],
          [
            "Will recognition results directly change progress?",
            "The system will list which records will be added or updated and explain why. They will be saved only after you check and confirm.",
          ],
          [
            "Do I need to fill in the application channel?",
            'The channel and associated job are both optional. For the channel, you can choose referral, official website, job platform, etc. If you are not sure yet, you can keep "Unknown".',
          ],
          [
            "Will earlier notifications overwrite newer progress?",
            "Notifications for the same company and role are merged. If you have already advanced to interview, importing an earlier application receipt will still preserve the interview progress.",
          ],
          [
            "What does receiving “Thank you for applying” mean?",
            "A standard receipt only indicates that the employer received your application. Notifications whose progress cannot be determined are marked “Pending confirmation.”",
          ],
          [
            "How can I see only jobs in the interview stage?",
            'Click "Interview" in the progress chart, and records at that stage will be displayed below.',
          ],
          [
            "Where can I view deadlines?",
            'Check "Next Step" and the due date in the record. Overdue dates are marked in red.',
          ],
          [
            "How do I export application records?",
            "Filter the records first, then export them as CSV or JSON. Choose CSV when viewing in Excel.",
          ],
          [
            "How do I view and schedule reminders?",
            'On the Home page, click "View All" in "Upcoming Reminders" to switch between list and month calendar. When creating a reminder, select a future time. Referral opportunities can be recorded in "Referrals".',
          ],
        ],
      },
      {
        label: "Job Mail",
        title: "Send and receive Job Mail",
        intro:
          "After linking an email account, you can view notifications, reply to emails, and add attachments here. Emails are sent only after you confirm.",
        action: "Open Job Mail",
        rows: [
          [
            "Mail",
            "Link email",
            "Select an email type and follow the prompts to complete authorization.",
          ],
          [
            "Inbox",
            "Review notifications",
            'Click "Preview and Confirm", then select the progress and reminders to update.',
          ],
          [
            "Send",
            "Reply to email",
            'Check the recipient, body, and resume version, then click "Send".',
          ],
        ],
        items: [
          [
            "How do I connect an email account?",
            "QQ and 163 email accounts require an authorization code. For Gmail and Outlook, follow the on-page prompts to sign in and authorize. For other email providers, enter the incoming and outgoing server information as instructed by the provider.",
          ],
          [
            "Which emails are included in the first sync?",
            "The first sync includes the inbox from the past 90 days, as well as sent, draft, and archived emails. While running, it syncs every 5 minutes by default; you can also click “Sync latest status.”",
          ],
          [
            "Will emails read on other devices update?",
            "After syncing, read, starred, replied, and deleted statuses will update with the mailbox. Replies sent on other devices will also appear in the original thread.",
          ],
          [
            "When can I select “Reply All”?",
            "“Reply All” only appears when the email has other recipients or CC recipients. The recipient list excludes your address and removes duplicates.",
          ],
          [
            "How do I attach a resume?",
            "When composing or replying, you can select a resume from Resume Center, an imported original resume file, or a file from your device. If sending fails, the message body and attachments are retained.",
          ],
          [
            "Do emails automatically update application progress?",
            "Click “Preview and Confirm” to review the linked job and recognition results. Progress and reminders are saved only after you check the box and confirm.",
          ],
          [
            "Will AI send emails directly after writing them?",
            "AI only creates a draft. Please check the recipients, body, and attachments, then click “Send”.",
          ],
          [
            "Can Career Assistant view emails?",
            "Email read access is off by default. Once enabled, it only allows reading Job Mail by default. You can adjust the read scope; when the assistant views emails, it will not change their read status.",
          ],
          [
            "What should I do if email sync is paused?",
            'If a message says authorization has expired, click "Re-authorize" and follow the prompts to log in, then sync again.',
          ],
          [
            "How can I recognize multiple emails at once?",
            'Select the emails and click "AI Recognition". When finished, the list updates automatically. "Resume Auto-Recognition" will re-evaluate categories while keeping linked jobs and progress.',
          ],
        ],
      },
    ],
  },
  {
    id: "interview",
    label: "Interview & Review",
    groups: [
      {
        label: "Interview & Review",
        title: "Interview & Review",
        intro:
          "Practice possible questions before interviews. After interviews, record the actual questions and answers so you are better prepared next time.",
        action: "Open Interview Simulation",
        rows: [
          [
            "Book",
            "Generate Question Bank",
            "Select a role, number of questions, and difficulty. During practice, click “Show Hint.”",
          ],
          [
            "Audio",
            "Interview Simulation",
            "Practice answering questions and follow-ups, and check whether you clearly explained your contribution.",
          ],
          [
            "Edit",
            "Interview Review",
            "Record actual questions and add examples and data you missed in your answers.",
          ],
        ],
        items: [
          [
            "How should I prepare for an interview?",
            'In "Personalized Question Bank," select a job and resume to practice basic questions, project follow-ups, and questions to ask the interviewer. After the interview, record the actual questions in "Interview Review."',
          ],
          [
            "Do I need to save the generated question bank manually?",
            'The question bank is saved automatically after generation and can be opened from history. Click "Continue Generating" to add more questions, or click "Save as Copy" to keep another copy.',
          ],
          [
            "Can I adjust the number of questions and difficulty?",
            'Yes. Each time, you can choose 3, 5, or 8 questions and set the difficulty and practice requirements. While answering, you can click "View Hint".',
          ],
          [
            "How can I review the results of a job search round?",
            "In Job Search Statistics, view applications, interviews, and offers, and compare results across different resume versions. You can write the lessons you want to keep into the Knowledge Base.",
          ],
        ],
      },
    ],
  },
];
