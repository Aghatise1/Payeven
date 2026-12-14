import type { BobChatReply } from "@payfair/shared";

const greeting = "(?:hi+|hey+|hello+|hiya|yo|sup|howdy|gm|gn|good\\s+(?:morning|afternoon|evening))";
const greetingOnly = new RegExp("^(?:(?:" + greeting + ")(?:[\\s,.!]+(?:there|@?bob))?|@?bob[\\s,.!]+" + greeting + ")[\\s,.!?]*$", "i");
const greetingPrefix = new RegExp("^(?:" + greeting + ")(?:[\\s,.!]+(?:there|@?bob))?[\\s,.!?:-]+", "i");

export function normalizeBobQuestion(raw: string): string {
  const message = raw.normalize("NFKC").replace(/[‘’]/g, "'").trim();
  if (greetingOnly.test(message)) return "hello";
  return message
    .replace(greetingPrefix, "")
    .replace(/^@?bob\s*(?:[,:!.-]\s*|\s+)/i, "")
    .replace(/,\s*@?bob[.!?]*$/i, "")
    .replace(/^(?:abeg|pls|plz|please|oya)[ ,!]+(?:bob[, ]+)?/i, "")
    .replace(/^(?:how far|how you dey|wetin dey happen|how body|how u dey)(?:[, ]+bob)?[?!. ]*$/i, "hello")
    .replace(/^(?:can|could) (?:u|you) (?:please )?(?=(?:buy|draft|schedule|create|show|check)\b)/i, "")
    .replace(/^help me (?:to )?(?=(?:buy|draft|schedule|create|check)\b)/i, "")
    .trim() || message;
}

export function answerBobGreeting(question: string, firstName: string): BobChatReply | null {
  if (/^(?:hello|how (?:are you|are you doing|is it going)|what's up)[.!? ]*$/i.test(question)) {
    return { text: "Hi " + firstName + "! I’m Bob, your PayEven assistant. I can help with bills, budgets, and quick finance questions. What are we working on?", actions: [] };
  }
  if (/^(?:thanks(?: you)?|thank you|cheers)[,.!? ]*$/i.test(question)) {
    return { text: "You’re welcome. I’m here if you need anything else.", actions: [] };
  }
  return null;
}

const financeGlossary: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(?:apy|annual percentage yield)$/, "APY is the yearly return on savings after compounding, assuming the rate and balance stay the same. A 5% APY turns 100,000 into about 105,000 after one year."],
  [/^(?:apr|annual percentage rate)$/, "APR is the annualised cost of borrowing. It can include certain fees, so compare the APR and total repayment across offers with the same term."],
  [/^compound(?:ed|ing)?(?: interest)?$/, "With compound interest, you earn interest on your original deposit and on interest already earned. At 5% per year, 100,000 grows to 110,250 after two years with yearly compounding."],
  [/^simple interest$/, "Simple interest is calculated on the original amount. For example, 5% per year on 100,000 adds 5,000 each year."],
  [/^(?:expense|expenses|spending)$/, "An expense is money you spend. Fixed expenses such as rent stay roughly steady, while variable expenses such as groceries can change month to month."],
  [/^(?:budget|budgeting|a budget)$/, "A budget is a plan for your income. List essential bills first, decide what to save, then set a limit for flexible spending. Compare the plan with what you actually spend."],
  [/^(?:emergency fund|an emergency fund|emergency savings)$/, "An emergency fund is money set aside for unexpected expenses or lost income. Start with one essential bill and build towards an amount that suits your expenses and income stability."],
  [/^inflation$/, "Inflation is a general rise in prices over time. When prices rise and your income stays the same, your money buys less."],
  [/^(?:exchange rate|forex rate)s?$/, "An exchange rate tells you how much one currency is worth in another. Check the actual conversion rate and fees together before sending or exchanging money."],
  [/^(?:market cap|market capitali[sz]ation)$/, "Market cap is the current price multiplied by the number of shares or tokens in circulation. It estimates the market’s valuation."],
  [/^liquidity$/, "Liquidity is how easily you can buy or sell an asset without moving its price much. High trading volume and a small gap between buy and sell prices often indicate better liquidity."],
  [/^diversification$/, "Diversification spreads exposure across investments so one poor result has less impact on the whole portfolio. It can reduce some risks, while the total value can still fall."],
  [/^(?:stablecoin|stable coin)s?$/, "A stablecoin aims to track another asset, often the US dollar. Its price can move away from that target, and its reserves and redemption rules vary by issuer."],
  [/^(?:net worth|net assets)$/, "Net worth is what you own minus what you owe. Add your assets, then subtract debts such as loans and credit card balances."],
  [/^(?:cash ?flow)$/, "Cash flow is money coming in and going out over a period. If you bring in 250,000 and spend 200,000 this month, your net cash flow is 50,000."],
  [/^(?:gross income|gross pay)$/, "Gross income is earnings before deductions such as taxes and pension contributions."],
  [/^(?:net income|net pay|take home pay)$/, "Net pay is what remains after deductions such as taxes and pension contributions. Use it when planning how much you can spend."],
];

export function answerFinanceQuestion(question: string): BobChatReply | null {
  const text = question.toLowerCase().replace(/[.!?]+$/, "").trim();
  const educational = /^(?:explain|what(?:'s| is| are| does)|what do you mean by|define|meaning of|tell me about|how (?:do|does) .+ work)\b/.test(text);
  if (educational && /\bapr\b/.test(text) && /\bapy\b/.test(text)) {
    return { text: "APR describes a yearly borrowing cost. APY describes a yearly return after compounding. Use APR and total repayment to compare loans, and APY to compare savings rates.", actions: [] };
  }
  if (educational && /\b(?:credit|debit|prepaid)\b/.test(text) && /\bcard\b/.test(text) &&
      !/\b(?:my|our|payeven)\b/.test(text)) {
    return { text: "A debit card spends money from a bank account. A prepaid card spends money you loaded onto it. A credit card borrows up to a limit and can charge interest on an unpaid balance.", actions: [] };
  }
  if (/^(?:how (?:do|can|should) i (?:budget|make a budget|start saving|save money|manage my money)|how to (?:budget|make a budget|save money))\b/.test(text)) {
    return { text: "Start with monthly take-home income. Subtract essentials and minimum debt payments, set aside an affordable savings amount, then split the remainder across flexible spending. If you share your income and regular bills, I can help you work out the numbers.", actions: [] };
  }
  const term = text
    .replace(/^(?:please\s+)?(?:explain|what(?:'s| is| are| does)|define|meaning of|tell me about|what do you mean by)\s+/, "")
    .replace(/^how (?:do|does) (.+) work$/, "$1")
    .replace(/^(?:an?|the)\s+/, "")
    .replace(/\s+(?:mean|stand for|in finance|in simple terms|please)$/, "");
  const match = financeGlossary.find(([aliases]) => aliases.test(term));
  return match?.[1] ? { text: match[1], actions: [] } : null;
}
