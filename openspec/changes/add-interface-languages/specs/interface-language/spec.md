## ADDED Requirements

### Requirement: Language setting
Settings SHALL have a top-level "Language" group, before Appearance, with one select offering "Follow browser" (default), "English" and "简体中文". The "Follow browser" option SHALL name the language it currently resolves to. Each language SHALL be named in its own language in every interface language. A language SHALL be offered only when its dictionary is complete and has been reviewed by a reader of that language. The choice SHALL be stored with the other settings in `chrome.storage.local`, and an unknown stored value SHALL fall back to "Follow browser".

#### Scenario: Default with an English browser
- **WHEN** Chrome's language is English and the user has never chosen a language
- **THEN** the interface is in English and the select shows "Follow browser (English)"

#### Scenario: Default with a Chinese browser
- **WHEN** Chrome's language is `zh-CN` and the user has never chosen a language
- **THEN** the interface is in Simplified Chinese

#### Scenario: Unsupported browser language
- **WHEN** Chrome's language is German, or `zh-TW`
- **THEN** "Follow browser" resolves to English

#### Scenario: Choosing a language
- **WHEN** the user chooses "简体中文" in an English browser
- **THEN** the popup switches to Simplified Chinese at once, without closing or reloading

#### Scenario: Finding the way back
- **WHEN** the interface is in Simplified Chinese and the user opens the Language select
- **THEN** the English option reads "English"

#### Scenario: Unknown stored value
- **WHEN** the stored language is `"xx"`
- **THEN** the popup and the worker follow the browser

### Requirement: Every interface string comes from the dictionary
All text Letterglance writes SHALL come from one dictionary shared by the popup, the sign-in pages and the worker: visible text, `aria-label`, `title`, `placeholder` and `alt` text, footer statuses, errors, page titles and notifications. Mail content, sender and account names, "Letterglance", sound, model and provider names, key names in shortcut hints, and Assist prompts SHALL NOT be translated. A string missing from a dictionary SHALL fall back to English. Strings SHALL NOT be used as identifiers in program logic.

#### Scenario: Notifications follow the setting
- **WHEN** the interface language is Simplified Chinese and two new messages arrive in one account
- **THEN** the notification's title, account line and buttons are in Simplified Chinese, and the sender and subject are as written

#### Scenario: Switching while notifications are on screen
- **WHEN** the user switches language while a notification is showing
- **THEN** that notification stays as it is and the next one uses the new language

#### Scenario: Sign-in pages
- **WHEN** the interface language is Simplified Chinese and the user adds an account
- **THEN** the sign-in page's heading, status, button and tab title are in Simplified Chinese

#### Scenario: Undo after a cancelled reply
- **WHEN** the interface language is Simplified Chinese and the user undoes a reply
- **THEN** the reply box reopens with the text, as it does in English

#### Scenario: Hard-coded text added later
- **WHEN** a component adds interface text outside the dictionary
- **THEN** `npm test` fails and names the file and line

#### Scenario: Incomplete dictionary
- **WHEN** an English string is added without its Simplified Chinese entry
- **THEN** type-checking fails

### Requirement: Plurals, dates, times and numbers follow the language
Plurals SHALL use the language's plural rules, and sentences SHALL be translated whole, never assembled from translated parts. Dates, times and numbers SHALL be formatted with `Intl` in the browser's locale when its language matches the interface language, otherwise in the interface language's default locale. English output SHALL stay as it was before this change.

#### Scenario: English unchanged
- **WHEN** the interface is in English with an `en-US` browser
- **THEN** times, dates, counts and plurals read exactly as before, for example "1 needs you.", "2 need you.", "Sat 9:00 AM" and "6.5k"

#### Scenario: Chinese formats
- **WHEN** the interface is in Simplified Chinese
- **THEN** a snooze wake time within the week reads like "周六09:00", and the glance verdict for 2 messages uses the Chinese sentence with the count

#### Scenario: Bulk action status
- **WHEN** the user archives 3 messages with the interface in Simplified Chinese
- **THEN** the footer shows one Chinese sentence with the number 3

#### Scenario: Regional English
- **WHEN** Chrome's locale is `en-GB` and the interface follows the browser
- **THEN** dates use day-month order, such as "8 Dec"

### Requirement: Chinese text uses a system CJK font
The document's `lang` SHALL match the resolved interface language. In Simplified Chinese, Atkinson Hyperlegible Next SHALL stay the face for Latin letters and digits, and Chinese characters SHALL use the platform's Simplified Chinese UI font (PingFang SC, Microsoft YaHei or Noto Sans CJK SC). No CJK web font SHALL be bundled. Chinese text SHALL be at least 11 px at Small, with no letter-spacing or italics, and weight levels SHALL stay distinct.

#### Scenario: Mixed text
- **WHEN** a Chinese status line contains a number and an email address
- **THEN** the digits and the address are set in Atkinson Hyperlegible Next and the Chinese in the system font

#### Scenario: Screen reader
- **WHEN** the interface is in Simplified Chinese
- **THEN** the popup's `<html>` element has `lang="zh-Hans"`

### Requirement: Translations fit every popup size
Every view SHALL fit at Small, Medium, Large and Extra large in every offered language, within Chrome's 600 px popup height. Account tabs, the sorting bar, segmented options, buttons, the header and the footer status bar SHALL NOT wrap or grow; text in them SHALL stay within a length budget, with an ellipsis and the full text as a tooltip only as a safety net. Scrolling regions MAY scroll. Development builds SHALL offer a pseudo-language that lengthens every string by about 40 % and marks it, to find overflow and unextracted text; it SHALL NOT ship.

#### Scenario: Extra large in Chinese
- **WHEN** Settings is open with Advanced unfolded at Extra large in Simplified Chinese
- **THEN** the popup stays within 600 px, the header and footer keep their height, and Settings scrolls

#### Scenario: Translation over budget
- **WHEN** a translated segmented option exceeds its budget
- **THEN** the unit tests fail and name the key

#### Scenario: Pseudo-language
- **WHEN** a developer selects the pseudo-language in the prototype
- **THEN** every extracted string appears marked and lengthened, and any unmarked text is a string that was not extracted

### Requirement: Text fields respect input methods
While an input method is composing (pinyin, kana and the like), Enter, Escape and arrow keys SHALL go to the input method and SHALL NOT submit, close, move the selection or trigger shortcuts, in every interface language.

#### Scenario: Searching in Chinese
- **WHEN** the user types pinyin in search and presses Enter to pick a candidate
- **THEN** the candidate is inserted and no result opens

#### Scenario: Renaming an account
- **WHEN** the user confirms a candidate with Enter while renaming an account
- **THEN** the field keeps focus and the name is not saved until the next Enter outside composition

### Requirement: Manifest strings from `_locales`
The extension's description, the toolbar button's default title and the keyboard shortcut's description SHALL come from `_locales` in English and Simplified Chinese, following Chrome's language. The name SHALL be "Letterglance" in every language. Once the worker runs, the toolbar title SHALL follow the interface language setting.

#### Scenario: Chinese Chrome
- **WHEN** Chrome's language is Simplified Chinese
- **THEN** `chrome://extensions` shows the Chinese description and the shortcut page the Chinese command description

#### Scenario: Manual choice
- **WHEN** Chrome is in English and the interface language is "简体中文"
- **THEN** the toolbar button's tooltip is in Simplified Chinese

#### Scenario: Missing message
- **WHEN** the manifest names a `__MSG_*__` key missing from a `messages.json`
- **THEN** the unit tests fail

### Requirement: Summary language stays separate
The interface language SHALL NOT change the Assist summary language, and the summary language SHALL NOT change the interface. Assist prompts SHALL be the same in every interface language. Summary language options SHALL be shown in the interface language.

#### Scenario: Switching the interface to Chinese
- **WHEN** the summary language is "Same as the email" and the user switches the interface to Simplified Chinese
- **THEN** the summary language stays "Same as the email", and an English email is still summarized in English

#### Scenario: Prompt unchanged
- **WHEN** the user summarizes the same message with the interface in English and then in Simplified Chinese, with the summary language set to Japanese
- **THEN** both requests carry the same prompt text
