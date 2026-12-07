import { useState } from "react";
import {
  Briefcase,
  House,
  CheckCircle,
  ArrowUpRight,
} from "@phosphor-icons/react";

const accounts = [
  {
    name: "Work",
    Icon: Briefcase,
    mail: [
      { subject: "Design review", sender: "Alex Lin", time: "12 min ago" },
      { subject: "Weekly update", sender: "Product team", time: "1 hr ago" },
    ],
  },
  {
    name: "Personal",
    Icon: House,
    mail: [
      { subject: "Weekend plans", sender: "Jamie Chen", time: "3 hrs ago" },
    ],
  },
];

export function App() {
  const [read, setRead] = useState([]);
  const total =
    accounts.reduce((sum, account) => sum + account.mail.length, 0) -
    read.length;
  return (
    <main aria-label="Mail notifications">
      <header>
        <h1>Inbox</h1>
        <span className="total">{total} unread</span>
      </header>
      {accounts.map(({ name, Icon, mail }) => {
        const unread = mail.filter(
          (message) => !read.includes(message.subject),
        );
        return (
          <section key={name} aria-label={name + " inbox"}>
            <div className="account">
              <span className={"icon " + name}>
                <Icon size={16} />
              </span>
              <h2>{name}</h2>
              <span className="count">({unread.length})</span>
            </div>
            <div className="letters">
              {unread.map(({ subject, sender, time }) => (
                <article key={subject}>
                  <div className="message">
                    <strong>{subject}</strong>
                    <small>{sender}</small>
                  </div>
                  <time>{time}</time>
                  <button
                    className="mark"
                    aria-label={"Mark " + subject + " as read"}
                    title="Mark as read"
                    onClick={() => setRead((current) => [...current, subject])}
                  >
                    <CheckCircle size={18} />
                  </button>
                </article>
              ))}
              {!unread.length && <p className="empty">All caught up</p>}
            </div>
          </section>
        );
      })}
      <div role="status">
        {read.length > 0 && (
          <div className="notice">
            <span>{read.at(-1)} marked as read</span>
            <button onClick={() => setRead((current) => current.slice(0, -1))}>
              Undo
            </button>
          </div>
        )}
      </div>
      <footer>
        <a href="https://mail.google.com/" target="_blank" rel="noreferrer">
          Open Gmail <ArrowUpRight size={14} />
        </a>
      </footer>
    </main>
  );
}
