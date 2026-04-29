//+------------------------------------------------------------------+
//|                                      TradingSignalExecutor.mq5   |
//|        trading-signal-watcher: Node.js → MT5 自動執行ブリッジ     |
//+------------------------------------------------------------------+
#property copyright "Idesignaz555 — trading-signal-watcher"
#property version   "1.00"
#property strict
#property description "Node.js のHTTP APIをポーリングしてXAUUSDの自動執行を行うEA"

#include <Trade/Trade.mqh>

//--- 入力パラメータ
input string InpServerUrl     = "http://127.0.0.1:3000"; // Node.js HTTP API のベースURL
input string InpApiToken      = "";                       // X-API-KEY（空なら送信しない）
input int    InpPollSeconds   = 10;                       // ポーリング間隔（秒）
input double InpFixedLot      = 0.01;                     // 固定ロット
input int    InpSlippagePts   = 30;                       // 許容スリッページ（pt）
input int    InpMagic         = 20260429;                 // マジックナンバー
input string InpSymbolFilter  = "XAUUSD";                 // 受け付けるシンボル名（ブローカー定義）

CTrade trade;

// signal_id ↔ ticket の対応（保有中のもの）
struct OpenSig { long sigId; ulong ticket; };
OpenSig openSigs[];

//+------------------------------------------------------------------+
int OnInit()
{
   trade.SetExpertMagicNumber(InpMagic);
   trade.SetDeviationInPoints(InpSlippagePts);
   trade.SetTypeFilling(ORDER_FILLING_IOC);

   // 既存ポジションを復元（EA再起動・チャート切り替え対応）
   RecoverOpenSignals();

   EventSetTimer(InpPollSeconds);
   PrintFormat("TradingSignalExecutor 起動: server=%s poll=%ds lot=%.2f recovered=%d",
               InpServerUrl, InpPollSeconds, InpFixedLot, ArraySize(openSigs));
   return(INIT_SUCCEEDED);
}

//+------------------------------------------------------------------+
//| 起動時に既存ポジションをスキャンして openSigs を復元する           |
//+------------------------------------------------------------------+
void RecoverOpenSignals()
{
   ArrayResize(openSigs, 0);
   int total = PositionsTotal();
   for(int i = 0; i < total; i++)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0) continue;
      if(!PositionSelectByTicket(ticket)) continue;

      long magic = PositionGetInteger(POSITION_MAGIC);
      if(magic != InpMagic) continue;

      string comment = PositionGetString(POSITION_COMMENT);
      // comment 形式: "sigid=123"
      int p = StringFind(comment, "sigid=");
      if(p < 0) continue;
      string idStr = StringSubstr(comment, p + 6);
      long sigId = (long)StringToInteger(idStr);
      if(sigId <= 0) continue;

      OpenSig os; os.sigId = sigId; os.ticket = ticket;
      int n = ArraySize(openSigs);
      ArrayResize(openSigs, n + 1);
      openSigs[n] = os;
      PrintFormat("既存ポジション復元: sigid=%I64d ticket=%I64u", sigId, ticket);
   }
}

void OnDeinit(const int reason)
{
   EventKillTimer();
}

//+------------------------------------------------------------------+
//| OnTimer: ポーリング + クローズ検知                                 |
//+------------------------------------------------------------------+
void OnTimer()
{
   PollPendingSignals();
   CheckClosedPositions();
}

//+------------------------------------------------------------------+
//| HTTP GET ヘルパ                                                    |
//+------------------------------------------------------------------+
bool HttpGet(const string url, string &response)
{
   string headers = BuildHeaders();
   char post[];
   char result[];
   string result_headers;

   ResetLastError();
   int status = WebRequest("GET", url, headers, 5000, post, result, result_headers);
   if(status == -1)
   {
      PrintFormat("WebRequest GET 失敗 url=%s err=%d (許可URLに %s を追加してください)",
                  url, GetLastError(), InpServerUrl);
      return false;
   }
   response = CharArrayToString(result, 0, ArraySize(result), CP_UTF8);
   return (status >= 200 && status < 300);
}

bool HttpPost(const string url, const string body, string &response)
{
   string headers = "Content-Type: application/json\r\n" + BuildHeaders();
   char post[];
   StringToCharArray(body, post, 0, StringLen(body), CP_UTF8);
   char result[];
   string result_headers;

   ResetLastError();
   int status = WebRequest("POST", url, headers, 5000, post, result, result_headers);
   if(status == -1)
   {
      PrintFormat("WebRequest POST 失敗 url=%s err=%d", url, GetLastError());
      return false;
   }
   response = CharArrayToString(result, 0, ArraySize(result), CP_UTF8);
   return (status >= 200 && status < 300);
}

string BuildHeaders()
{
   if(StringLen(InpApiToken) == 0) return "";
   return "X-API-KEY: " + InpApiToken + "\r\n";
}

//+------------------------------------------------------------------+
//| 簡易JSONパーサ（既知の単純形のみ対応）                             |
//+------------------------------------------------------------------+
// "key":value の value 文字列を取り出す（数値・文字列・null・boolean いずれも文字列で返す）
bool ExtractJsonValue(const string json, const string key, int from, string &outVal, int &nextPos)
{
   string needle = "\"" + key + "\"";
   int p = StringFind(json, needle, from);
   if(p < 0) return false;
   p = StringFind(json, ":", p + StringLen(needle));
   if(p < 0) return false;
   p++;
   while(p < StringLen(json) && (StringGetCharacter(json, p) == ' ' || StringGetCharacter(json, p) == '\t')) p++;

   if(p >= StringLen(json)) return false;
   ushort first = StringGetCharacter(json, p);

   if(first == '"')
   {
      int q = StringFind(json, "\"", p + 1);
      if(q < 0) return false;
      outVal = StringSubstr(json, p + 1, q - p - 1);
      nextPos = q + 1;
      return true;
   }

   // 数値・true/false/null
   int q = p;
   while(q < StringLen(json))
   {
      ushort c = StringGetCharacter(json, q);
      if(c == ',' || c == '}' || c == ']' || c == ' ' || c == '\n' || c == '\r' || c == '\t') break;
      q++;
   }
   outVal = StringSubstr(json, p, q - p);
   nextPos = q;
   return true;
}

bool ExtractJsonNumber(const string json, const string key, int from, double &outVal, int &nextPos)
{
   string s;
   if(!ExtractJsonValue(json, key, from, s, nextPos)) return false;
   if(s == "null") { outVal = 0.0; return false; }
   outVal = StringToDouble(s);
   return true;
}

bool ExtractJsonInt(const string json, const string key, int from, long &outVal, int &nextPos)
{
   string s;
   if(!ExtractJsonValue(json, key, from, s, nextPos)) return false;
   if(s == "null") return false;
   outVal = (long)StringToInteger(s);
   return true;
}

bool ExtractJsonString(const string json, const string key, int from, string &outVal, int &nextPos)
{
   return ExtractJsonValue(json, key, from, outVal, nextPos);
}

//+------------------------------------------------------------------+
//| Pending シグナルをサーバーから取得して順次発注                     |
//+------------------------------------------------------------------+
void PollPendingSignals()
{
   string response;
   if(!HttpGet(InpServerUrl + "/api/signals/pending", response)) return;

   // data 配列を見つける（"data":[...]）
   int dataPos = StringFind(response, "\"data\"");
   if(dataPos < 0) return;
   int arrStart = StringFind(response, "[", dataPos);
   if(arrStart < 0) return;
   int arrEnd = StringFind(response, "]", arrStart);
   if(arrEnd < 0) return;
   if(arrEnd - arrStart <= 1) return; // 空配列

   int cursor = arrStart + 1;
   while(cursor < arrEnd)
   {
      int objStart = StringFind(response, "{", cursor);
      if(objStart < 0 || objStart > arrEnd) break;
      int objEnd = StringFind(response, "}", objStart);
      if(objEnd < 0 || objEnd > arrEnd) break;

      string obj = StringSubstr(response, objStart, objEnd - objStart + 1);
      ProcessOneSignal(obj);
      cursor = objEnd + 1;
   }
}

void ProcessOneSignal(const string obj)
{
   long sigId = 0;
   string symbol = "", direction = "";
   double entryPrice = 0, tp = 0, sl = 0;
   int dummy = 0;

   if(!ExtractJsonInt(obj, "id", 0, sigId, dummy)) return;
   if(!ExtractJsonString(obj, "symbol", 0, symbol, dummy)) return;
   if(!ExtractJsonString(obj, "direction", 0, direction, dummy)) return;
   ExtractJsonNumber(obj, "entryPrice", 0, entryPrice, dummy);
   ExtractJsonNumber(obj, "tp", 0, tp, dummy);
   ExtractJsonNumber(obj, "sl", 0, sl, dummy);

   if(symbol != InpSymbolFilter)
   {
      PrintFormat("signal #%I64d skip: symbol=%s が対象外", sigId, symbol);
      AckFailed(sigId);
      return;
   }

   if(!SymbolSelect(symbol, true))
   {
      PrintFormat("SymbolSelect 失敗: %s", symbol);
      AckFailed(sigId);
      return;
   }

   double ask = SymbolInfoDouble(symbol, SYMBOL_ASK);
   double bid = SymbolInfoDouble(symbol, SYMBOL_BID);
   bool isBuy = (direction == "LONG");
   double price = isBuy ? ask : bid;
   if(price <= 0)
   {
      PrintFormat("signal #%I64d skip: 現在価格取得不可", sigId);
      AckFailed(sigId);
      return;
   }

   bool ok = isBuy
      ? trade.Buy(InpFixedLot, symbol, price, sl, tp, "sigid=" + (string)sigId)
      : trade.Sell(InpFixedLot, symbol, price, sl, tp, "sigid=" + (string)sigId);

   if(!ok)
   {
      PrintFormat("signal #%I64d 発注失敗: retcode=%d %s",
                  sigId, trade.ResultRetcode(), trade.ResultRetcodeDescription());
      AckFailed(sigId);
      return;
   }

   ulong ticket = trade.ResultOrder();
   double dealPrice = trade.ResultPrice();

   // ResultPrice が 0 の場合（ブローカー非同期応答）はHistoryDealから約定価格を取得
   if(dealPrice == 0.0)
   {
      ulong dealTicket = trade.ResultDeal();
      if(dealTicket > 0 && HistoryDealSelect(dealTicket))
         dealPrice = HistoryDealGetDouble(dealTicket, DEAL_PRICE);
      if(dealPrice == 0.0)
         dealPrice = isBuy ? SymbolInfoDouble(symbol, SYMBOL_ASK) : SymbolInfoDouble(symbol, SYMBOL_BID);
   }

   PrintFormat("signal #%I64d 発注成功 ticket=%I64u price=%.5f", sigId, ticket, dealPrice);

   AckExecuted(sigId, ticket, dealPrice);

   OpenSig os; os.sigId = sigId; os.ticket = ticket;
   int n = ArraySize(openSigs);
   ArrayResize(openSigs, n + 1);
   openSigs[n] = os;
}

void AckExecuted(long sigId, ulong ticket, double price)
{
   string body = StringFormat("{\"ticket\":%I64u,\"executedPrice\":%.5f}", ticket, price);
   string url = StringFormat("%s/api/signals/%I64d/ack", InpServerUrl, sigId);
   string resp;
   HttpPost(url, body, resp);
}

void AckFailed(long sigId)
{
   string body = "{\"failed\":true}";
   string url = StringFormat("%s/api/signals/%I64d/ack", InpServerUrl, sigId);
   string resp;
   HttpPost(url, body, resp);
}

//+------------------------------------------------------------------+
//| 保有ポジションを監視し、クローズしたものを outcomes に通知         |
//+------------------------------------------------------------------+
void CheckClosedPositions()
{
   int i = 0;
   while(i < ArraySize(openSigs))
   {
      ulong ticket = openSigs[i].ticket;
      long sigId = openSigs[i].sigId;

      if(PositionSelectByTicket(ticket))
      {
         i++;
         continue; // まだ保有中
      }

      // クローズ済み → 履歴から最後のディール情報を取得
      double pnl = 0; bool hitTp = false; bool hitSl = false;
      if(LookupClosedDeal(ticket, pnl, hitTp, hitSl))
      {
         PostOutcome(sigId, pnl, hitTp, hitSl);
      }
      else
      {
         // 履歴が拾えなくてもCLOSEDだけは通知
         PostOutcome(sigId, 0, false, false);
      }

      // 配列から削除
      int n = ArraySize(openSigs);
      for(int j = i; j < n - 1; j++) openSigs[j] = openSigs[j + 1];
      ArrayResize(openSigs, n - 1);
   }
}

bool LookupClosedDeal(ulong posTicket, double &pnl, bool &hitTp, bool &hitSl)
{
   if(!HistorySelect(0, TimeCurrent())) return false;

   double totalPnl = 0;
   bool found = false;
   ulong reasonOut = 0;

   int total = HistoryDealsTotal();
   for(int k = 0; k < total; k++)
   {
      ulong dealTicket = HistoryDealGetTicket(k);
      if(dealTicket == 0) continue;
      if((ulong)HistoryDealGetInteger(dealTicket, DEAL_POSITION_ID) != posTicket) continue;

      totalPnl += HistoryDealGetDouble(dealTicket, DEAL_PROFIT)
                + HistoryDealGetDouble(dealTicket, DEAL_SWAP)
                + HistoryDealGetDouble(dealTicket, DEAL_COMMISSION);
      ENUM_DEAL_ENTRY entry = (ENUM_DEAL_ENTRY)HistoryDealGetInteger(dealTicket, DEAL_ENTRY);
      if(entry == DEAL_ENTRY_OUT)
      {
         reasonOut = (ulong)HistoryDealGetInteger(dealTicket, DEAL_REASON);
         found = true;
      }
   }

   if(!found) return false;

   pnl = totalPnl;
   hitTp = (reasonOut == DEAL_REASON_TP);
   hitSl = (reasonOut == DEAL_REASON_SL);
   return true;
}

void PostOutcome(long sigId, double pnl, bool hitTp, bool hitSl)
{
   string body = StringFormat(
      "{\"signalId\":%I64d,\"hitTp\":%s,\"hitSl\":%s,\"pnlPips\":%.2f,\"notes\":\"closed by EA\"}",
      sigId,
      hitTp ? "true" : "false",
      hitSl ? "true" : "false",
      pnl);
   string url = InpServerUrl + "/api/outcomes";
   string resp;
   if(HttpPost(url, body, resp))
      PrintFormat("signal #%I64d outcome送信完了 pnl=%.2f", sigId, pnl);
   else
      PrintFormat("signal #%I64d outcome送信失敗", sigId);
}
//+------------------------------------------------------------------+
