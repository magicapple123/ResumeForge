// SPDX-License-Identifier: Apache-2.0
/** User guide content segment, localized for the English interface. */
import type { GuideManualSection } from "../../../features/user-guide/guideManualTypes";

export const GUIDE_MANUAL_PART_C: GuideManualSection[] = [
  {
    id: "materials",
    label: "Materials & Workspace",
    groups: [
      {
        label: "Materials & Workspace",
        title: "Materials Box, Knowledge Base, and Workspace",
        intro:
          "Materials Box stores original files, Knowledge Base organizes notes, and Workspace manages commonly used skills and resume layouts.",
        action: "Open Materials Box",
        rows: [
          [
            "FolderOpen",
            "Store Assets",
            "Store work samples, certificates, screenshots, and links in Materials Box.",
          ],
          [
            "Book",
            "Organize Notes",
            "Write interview questions and answers and company research findings into Knowledge Base.",
          ],
          ["Appstore", "Set Layout", "Adjust line spacing, margins, and colors in Workspace."],
        ],
        items: [
          [
            "What can the Materials Box store?",
            "It can store text, links, images, and files. Drag files in to add them; click the relevant material to view the body text, notes, and attachments.",
          ],
          [
            "Where can I find uploaded files?",
            'Open "My Files" in the Materials Box to view images and documents in the current dataset. After switching datasets, the displayed files will change too.',
          ],
          [
            "How should I organize job search notes?",
            "Record interview questions, resume revision suggestions, or company research findings in the Knowledge Base. Add categories and tags so you can find them by company or keyword.",
          ],
          [
            "How do I choose between Materials Box and Knowledge Base?",
            "Put original files, screenshots, and links in the Materials Box. Put organized Q&A, interview summaries, and industry notes in the Knowledge Base.",
          ],
          [
            "How do I quickly save a note?",
            "Press Ctrl+S or Ctrl+Enter to save. On macOS, use ⌘ instead of Ctrl. If you need to edit the title, the body you have already written will be preserved.",
          ],
          [
            "How do I save an assistant conversation?",
            'Open the "More" menu next to the conversation to save the conversation to Materials Box or export it as a Markdown file.',
          ],
          [
            "How do I create an assistant skill?",
            'In "Skills" in "Workspace", save frequently used requirements and reference files. Skills generated from conversations must be verified first. To use them, select them before sending a message; up to 8 can be selected per message.',
          ],
          [
            "How do I create my own layout?",
            'In Workspace, open "Layouts" and click "Custom Layout" to adjust line height, margins, section spacing, and accent color.',
          ],
          [
            "Can I ask the Career Assistant to adjust the layout?",
            'On the Layout page, click "Create with Career Assistant" and clearly state the settings you want to change. After confirming the result, return to Workspace to save.',
          ],
          [
            "How can I focus my review before an interview?",
            'Open "Interview Overview" to view company research, interview experiences, and Q&A by company. You can practice with "Random Question Self-Test" and add content you need to review again to the review queue.',
          ],
        ],
      },
    ],
  },
  {
    id: "assistant-ai",
    label: "Assistant & AI Configuration",
    groups: [
      {
        label: "Career Assistant",
        title: "Use Career Assistant",
        intro:
          "On other pages, you can also open Career Assistant by clicking the 投投 floating ball.",
        action: "Open Career Assistant",
        rows: [
          [
            "Message",
            "Describe your needs",
            "For example, “Which three experiences does this role value most?”",
          ],
          [
            "Link",
            "Add supporting materials",
            "Select relevant jobs, resumes, or paste a job posting screenshot.",
          ],
          [
            "FileSearch",
            "Verify results",
            "Compare with the original materials and check responsibilities, dates, and data.",
          ],
        ],
        items: [
          [
            "What can the assistant look up?",
            "Within the scope you allow, the assistant can look up jobs, materials, reminders, interview records, and job search statistics, and can also compile the reasons for failed applications.",
          ],
          [
            "What can the assistant modify?",
            "It can add or modify notes, reminders, and job search progress, and add notes to or favorite resumes. Personal experiences such as education, work, and projects can only be added.",
          ],
          [
            'Can I just say "tomorrow afternoon"?',
            "The assistant will refer to your device's date and time. When setting reminders, please verify the specific date and time.",
          ],
          [
            "Can the assistant delete materials?",
            "You need to complete deletions on the corresponding page. If you delete something by mistake, you can find it in the Recycle Bin.",
          ],
          [
            "How can I verify the statistics provided by the assistant?",
            "When you ask about the number of jobs or reminders, the assistant first queries the records. You can also ask it to list the relevant items so you can check them one by one.",
          ],
          [
            "Where can I see what changes the assistant made?",
            'Expand "What the assistant did" in the reply to view the changes and failed items.',
          ],
          [
            "How do I limit what the assistant can read and modify?",
            'By default, "View only" hides your name, phone number, email, and photo in your Personal Profile. If you allow broader read access, the relevant content may be sent to the selected provider. "Full permissions" allows direct changes to your data, so choose as needed.',
          ],
          [
            "How do I attach a screenshot or file?",
            'Paste a screenshot or click "Attach." You can add up to 4 files each time, each no larger than 2 MB. The screenshot will be sent with this question and the next one.',
          ],
          [
            "How do I view the sources for web search?",
            'After you enable web access, the assistant can search the web as needed. Expand "References" below the answer and click a title to view the original page.',
          ],
          [
            "Do selected skills remain active?",
            "Skills apply only to the next message and are cleared automatically after sending. Select them again when needed; you can select up to 8 per message.",
          ],
          [
            "How do I modify assistant skills?",
            "In Workspace > Skills, edit the usage requirements or reference files. In the chat input area, click Skills and select the items to use for this session.",
          ],
          [
            "How do I organize conversations?",
            "In the conversation list, right-click a conversation to rename, pin, archive, export, or continue in a new conversation.",
          ],
          [
            "What happens if I edit a sent message?",
            "After you edit and resend, the original message and subsequent content will be replaced. If you need to preserve the original conversation, you can continue in a new conversation first.",
          ],
          [
            "How do I switch models?",
            "Select a model at the top of the page. The current model name is displayed next to the input box. For models that support adjusting thinking intensity, you can set it next to the input box.",
          ],
          [
            "Can multi-step tasks still be adjusted after they start?",
            "Complex tasks list a plan first. You can adjust the steps first; when you see “Awaiting Your Confirmation,” review the content before and after the changes, then confirm.",
          ],
          [
            "How do I stop content that is being generated?",
            "Click “Stop” to end the current generation. After switching pages, the task will continue running; you can view its progress in “Background Tasks.”",
          ],
          [
            "How do I download files organized by the assistant?",
            "You can ask the assistant to export your resume, or organize the content into a table or document. After it is generated, click the download link in the reply, or find it in the Materials Box.",
          ],
        ],
      },
      {
        label: "Configure AI",
        title: "Configure AI Model",
        intro:
          "You can skip this step when writing a resume manually or managing jobs. Configure a model when you need AI to generate a resume or ask the assistant questions.",
        action: "Open Settings",
        rows: [
          [
            "Setting",
            "Create configuration",
            "In Settings, open “AI Model” and click “New Configuration”.",
          ],
          [
            "Key",
            "Enter information",
            "Select a provider, enter the API Key, and verify the model name.",
          ],
          ["CheckCircle", "Test connection", "Click “Test Connection” and save after it succeeds."],
        ],
        items: [
          [
            "Do I have to configure AI to use Resume Center?",
            "You can write resumes manually, organize materials, and manage jobs directly. Configure a model only when you need AI generation, job interpretation, or Career Assistant.",
          ],
          [
            "How do I use provider presets?",
            "After selecting a provider, the system will fill in the commonly used address and model name. Verify the models available to your account, then enter the API Key provided by the provider.",
          ],
          [
            "How do I use Claude directly?",
            'Select the "Claude (Anthropic native)" preset, and verify the automatically filled-in address, model name, and API protocol.',
          ],
          [
            "How do I enter my own service address?",
            '"Custom Model" retains the content you have entered. "Fully Manual Configuration" clears the service address (Base URL) and model name so you can re-enter them.',
          ],
          [
            "What if I can't find the model name?",
            'Click "Get Available Models". If the list is empty, try again, or manually enter the name provided by the service provider.',
          ],
          [
            "How should I choose the API protocol?",
            'Prefer the service provider preset. When entering it manually, expand "View Protocol Support by Provider" and choose according to the service provider\'s instructions.',
          ],
          [
            "How do I confirm that the model is available?",
            'Click "Test Connection", then save after it succeeds. To switch configurations, click "Use" on the corresponding record. Records labeled "In Use" are the current configuration.',
          ],
          [
            "How do I search for similar notes by meaning?",
            'In "Settings" > "AI Model", turn on "Semantic Search" and select a local or remote service. If it is turned off or temporarily unavailable, the system will fall back to keyword search.',
          ],
          [
            "Where is the API Key stored?",
            "The key is stored in the local database. When using a model, requests are sent to the selected provider. When editing an existing configuration, leaving the key blank keeps the original key.",
          ],
          [
            "Does voice dictation require separate setup?",
            'Open "Voice & Interview" in "Settings" and configure "Speech Transcription". During dictation, audio is sent to the selected provider, and the recognized text is inserted into the input field.',
          ],
        ],
      },
    ],
  },
  {
    id: "backup",
    label: "Backup & Update",
    groups: [
      {
        label: "Backup & Update",
        title: "Backup & Update",
        intro:
          'Before switching computers, export a complete backup from "Datasets". Automatic backups only save the database; they do not include attachments or fonts.',
        action: "Open Settings",
        rows: [
          [
            "Database",
            "Export backup",
            'Open "Datasets" in "Settings" and choose the export scope.',
          ],
          [
            "FolderOpen",
            "Check files",
            "Confirm that attachments and fonts are included in the backup before transferring the files to the new computer.",
          ],
          [
            "Reload",
            "Check for updates",
            'Open "Updates & Help" to view available versions and update notes.',
          ],
        ],
        items: [
          [
            "Where do I find accidentally deleted records?",
            'Open the "Recycle Bin" in the sidebar to find accidentally deleted resumes, jobs, materials, reminders, notes, or conversations.',
          ],
          [
            "How do I restore accidentally deleted content?",
            'In the Recycle Bin, select the record and click Restore. You can select multiple records at once. "Delete Permanently" requires confirmation again; once confirmed, it cannot be restored.',
          ],
          [
            "Why can't I find deleted records?",
            "Records moved to the Recycle Bin are removed from lists, search, and homepage statistics. They can be viewed again after restoration.",
          ],
          [
            "How do I make a complete backup when switching computers?",
            'In "Settings", open "Datasets" and export the current or all datasets, including attachments, custom fonts, and model configurations. Automatic backups save only the database. Note any omitted items indicated during export.',
          ],
          [
            "How do I specify an export folder?",
            'On this device, open the Data options in "Settings" and select where to save exported files.',
          ],
          [
            "Will importing a backup overwrite my current data?",
            "By default, a new dataset is created. If attachment checks fail, first review the prompt. You can also choose to skip problematic attachments and import only the database contents.",
          ],
          [
            "How can I check how much storage my materials are using?",
            "Go to “Settings” > “Data & Storage” to view the size of various file types and historical backups.",
          ],
          [
            "Will backups include model API keys?",
            "Yes, by default. To exclude keys, clear “Include LLM API Key in backup” before exporting. After restoring, you can test the connection in Model Settings.",
          ],
          [
            "How do I hide less-used menus?",
            'Open "Appearance & Language" in "Settings", then adjust the displayed items under "Interface & Navigation". Hidden entries retain their data; click "Restore Default Display" to restore them.',
          ],
          [
            "What are some common keyboard shortcuts?",
            'Ctrl+K to search, Ctrl+S to save, Ctrl+Z to undo, Ctrl+J to open or collapse Career Assistant. On macOS, use the ⌘ key. You can change these in "Usage Habits" under "Settings".',
          ],
          [
            "How do I check for updates?",
            "Open “Updates & Help” in “Settings”. After the Windows download completes, you can click “Restart and Install”. Selecting “Later” will pause reminders for 24 hours.",
          ],
          [
            "Do I need to back up before uninstalling?",
            "If you need to keep your data, export a full backup first and store it outside the program directory. The uninstall method depends on the installed version.",
          ],
          [
            "How do I start or stop the source-code version?",
            "On Windows, use start.cmd and stop.cmd; on macOS, use start.command and stop.command; on Linux, use start.sh and stop.sh.",
          ],
          [
            "Where can I view the source code or report issues?",
            "Click the GitHub icon in the page header to open the project homepage. You can submit issues in Issues. Please remove personal information from screenshots first.",
          ],
          [
            "How do I reopen the User Guide?",
            'At the bottom of the sidebar, click "User Guide". To exit Resume Center, use "Exit" at the top of the page.',
          ],
          [
            "Will the Online Demo save my changes?",
            'The "Online Demo" on the official website uses demo data, and AI replies are pre-recorded examples. Changes are not saved after the demo ends.',
          ],
        ],
      },
    ],
  },
];
